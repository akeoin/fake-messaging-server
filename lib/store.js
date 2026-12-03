'use strict';

const config = require('./config');
const { createMessage } = require('./message');
const { bus } = require('./events');
const { senderOf, isFromEnvironment, isUnassignedFrom } = require('./environments');

/** @type {ReturnType<typeof createMessage>[]} newest first */
const messages = [];
/**
 * Heavy email parts by message id — raw source (Buffer) and attachment bytes — kept out
 * of list/SSE payloads. Map order is insertion order, so the first entries are the oldest.
 */
const blobs = new Map();
let blobBytes = 0;
// ponytail: in-memory with one global budget; the oldest blobs are dropped first (the message
// stays, its Raw tab and attachments go). Spill to disk if teams need more history.
const MAX_BLOB_BYTES = 200 * 1024 * 1024;

const dropBlob = (id) => {
  const blob = blobs.get(id);
  if (!blob) return;
  blobBytes -= blob.bytes;
  blobs.delete(id);
};

const push = ({ raw, files = [], ...input }) => {
  const record = createMessage(input);
  messages.unshift(record);
  if (raw) {
    const bytes = raw.length + files.reduce((n, f) => n + f.content.length, 0);
    blobs.set(record.id, { raw, files, bytes });
    blobBytes += bytes;
    for (const id of blobs.keys()) {
      if (blobBytes <= MAX_BLOB_BYTES) break;
      dropBlob(id);
    }
  }
  while (messages.length > config.maxMessages) {
    dropBlob(messages.pop().id);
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

const list = (opts = {}) => {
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

  const total = filtered.length;
  const limit = Math.min(
    Math.max(Number(opts.limit) || 100, 1),
    config.maxMessages,
  );
  const offset = Math.max(Number(opts.offset) || 0, 0);
  const data = filtered.slice(offset, offset + limit);

  return { data, total, limit, offset };
};

const clear = () => {
  messages.length = 0;
  blobs.clear();
  blobBytes = 0;
  bus.emit('messages:cleared');
};

/** Distinct senders in the inbox that belong to no environment, sorted. */
const unassignedSenders = () => {
  const senders = new Set();
  for (const m of messages) {
    const sender = senderOf(m);
    if (sender && !config.environments.some((env) => isFromEnvironment(m, env))) senders.add(sender);
  }
  return [...senders].sort();
};

const getById = (id) => messages.find((m) => m.id === id) || null;

const size = () => messages.length;

const getRaw = (id) => blobs.get(id)?.raw ?? null;

const getAttachment = (id, index) => blobs.get(id)?.files[index] ?? null;

module.exports = { push, list, clear, getById, getRaw, getAttachment, size, unassignedSenders };
