'use strict';

const config = require('./config');
const { createMessage } = require('./message');
const { bus } = require('./events');
const { senderOf, isFromEnvironment, isUnassignedFrom } = require('./environments');

/** @type {ReturnType<typeof createMessage>[]} newest first */
const messages = [];
/** Raw email source (Buffer) + attachment bytes by message id, kept out of list/SSE payloads. */
const blobs = new Map();
/** Approximate bytes held per message (record + blobs), for the memory budget. */
const sizes = new Map();
let storedBytes = 0;

// ponytail: one in-memory budget (STORE_MAX_MB) across bodies, raw sources and attachments;
// the oldest messages are evicted first. Spill to disk if teams need more history.
const approxBytes = (record, raw, files) =>
  JSON.stringify(record).length +
  (raw ? raw.length : 0) +
  files.reduce((n, f) => n + f.content.length, 0);

const free = (id) => {
  storedBytes -= sizes.get(id) || 0;
  sizes.delete(id);
  blobs.delete(id);
};

const evictOldest = () => free(messages.pop().id);

const push = ({ raw, files = [], ...input }) => {
  const record = createMessage(input);
  const bytes = approxBytes(record, raw, files);
  messages.unshift(record);
  sizes.set(record.id, bytes);
  storedBytes += bytes;
  if (raw) blobs.set(record.id, { raw, files });
  while (
    messages.length > config.maxMessages ||
    (storedBytes > config.storeMaxBytes && messages.length > 1)
  ) {
    evictOldest();
  }
  bus.emit('message:created', record);
  return record;
};

const matchesQuery = (msg, q) => {
  if (!q) return true;
  const hay = [
    msg.body,
    msg.html,
    msg.subject,
    msg.from,
    msg.template,
    msg.messageId,
    ...(msg.to || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
};

/** Messages matching the inbox filters (all of them when no filter is set). */
const matching = (opts = {}) => {
  const channel = opts.channel ? String(opts.channel).toLowerCase() : '';
  const contentType = opts.contentType ? String(opts.contentType).toLowerCase() : '';
  const q = opts.q ? String(opts.q).trim().toLowerCase() : '';
  const fromFilter = opts.from ? String(opts.from).trim().toLowerCase() : '';
  const toFilter = opts.to ? String(opts.to).trim().toLowerCase() : '';

  let filtered = messages;
  if (channel) filtered = filtered.filter((m) => m.channel === channel);
  if (contentType) filtered = filtered.filter((m) => m.contentType === contentType);
  if (fromFilter) {
    filtered = filtered.filter((m) => (m.from || '').toLowerCase().includes(fromFilter));
  }
  if (toFilter) {
    filtered = filtered.filter((m) =>
      (m.to || []).some((t) => String(t).toLowerCase().includes(toFilter)),
    );
  }
  if (opts.env) filtered = filtered.filter((m) => isFromEnvironment(m, opts.env));
  if (opts.sender) {
    const sender = String(opts.sender).trim().toLowerCase();
    filtered = filtered.filter((m) => isUnassignedFrom(m, sender, config.environments));
  }
  if (q) filtered = filtered.filter((m) => matchesQuery(m, q));
  return filtered;
};

const list = (opts = {}) => {
  const filtered = matching(opts);
  const total = filtered.length;
  const limit = Math.min(
    Math.max(Number(opts.limit) || 100, 1),
    config.maxMessages,
  );
  const offset = Math.max(Number(opts.offset) || 0, 0);
  const data = filtered.slice(offset, offset + limit);

  return { data, total, limit, offset };
};

/** Deletes the messages for which `drop` is true; returns how many went. */
const removeWhere = (drop) => {
  let kept = 0;
  for (const m of messages) {
    if (drop(m)) free(m.id);
    else messages[kept++] = m;
  }
  const removed = messages.length - kept;
  messages.length = kept;
  if (removed) bus.emit('messages:deleted');
  return removed;
};

/** Deletes what the inbox filters match: everything when no filter is set. */
const remove = (opts = {}) => {
  const ids = new Set(matching(opts).map((m) => m.id));
  return removeWhere((m) => ids.has(m.id));
};

const removeById = (id) => removeWhere((m) => m.id === id) > 0;

/** Every distinct sender and recipient in the inbox, sorted: suggestions for From / To. */
const addresses = () => {
  const from = new Set();
  const to = new Set();
  for (const m of messages) {
    const sender = senderOf(m);
    if (sender) from.add(sender);
    for (const r of m.to || []) if (r) to.add(String(r));
  }
  return { from: [...from].sort(), to: [...to].sort() };
};

const getById = (id) => messages.find((m) => m.id === id) || null;

const size = () => messages.length;

const bytesUsed = () => storedBytes;

const getRaw = (id) => blobs.get(id)?.raw ?? null;

const getAttachment = (id, index) => blobs.get(id)?.files[index] ?? null;

module.exports = { push, list, remove, removeById, getById, getRaw, getAttachment, size, bytesUsed, addresses };
