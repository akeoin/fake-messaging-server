'use strict';

const config = require('./config');
const { createMessage } = require('./message');
const { bus } = require('./events');

/** @type {ReturnType<typeof createMessage>[]} newest first */
const messages = [];

const push = (input) => {
  const record = createMessage(input);
  messages.unshift(record);
  while (messages.length > config.maxMessages) {
    messages.pop();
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
  bus.emit('messages:cleared');
};

const getById = (id) => messages.find((m) => m.id === id) || null;

const size = () => messages.length;

module.exports = { push, list, clear, getById, size };
