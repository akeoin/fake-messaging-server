'use strict';

const config = require('../lib/config');
const store = require('../lib/store');
const { info } = require('../lib/log');

/** Inbox filters from the query string; null when it names an unknown environment. */
const filtersOf = (query) => {
  const env = query.env ? config.environments.find((e) => e.name === query.env) : undefined;
  if (query.env && !env) return null;
  const { channel, contentType, q, sender, from, to } = query;
  return { env, channel, contentType, q, sender, from, to };
};

const listMessages = (req, res) => {
  const filters = filtersOf(req.query);
  if (!filters) return res.status(400).json({ error: 'unknown environment' });
  return res.json(store.list({ ...filters, limit: req.query.limit, offset: req.query.offset }));
};

/** Filter options: environment names (their logins stay server-side) and unassigned senders. */
const listEnvironments = (_req, res) => {
  res.json({
    environments: config.environments.map((e) => e.name),
    senders: store.unassignedSenders(),
  });
};

const getMessage = (req, res) => {
  const item = store.getById(req.params.id);
  if (!item) return res.status(404).json({ error: 'not found' });
  return res.json({ data: item });
};

/** Original email source (RFC 822), for the Raw tab and .eml download. */
const getRawMessage = (req, res) => {
  const raw = store.getRaw(req.params.id);
  if (raw === null) return res.status(404).json({ error: 'not found' });
  // Plain text (+ helmet's nosniff): the browser never renders untrusted mail as HTML here.
  res.type('text/plain; charset=utf-8');
  return res.send(raw);
};

/** One attachment, always downloaded — never rendered in the inbox's origin. */
const getAttachment = (req, res) => {
  const file = store.getAttachment(req.params.id, Number(req.params.index));
  if (!file) return res.status(404).json({ error: 'not found' });
  res.attachment(file.filename);
  res.type('application/octet-stream');
  res.set('Content-Security-Policy', "sandbox; default-src 'none'");
  return res.send(file.content);
};

/** Deletes what the filters match (same query as GET /messages): no filter clears the inbox. */
const deleteMessages = (req, res) => {
  const filters = filtersOf(req.query);
  if (!filters) return res.status(400).json({ error: 'unknown environment' });
  const deleted = store.remove(filters);
  info('api', `deleted ${deleted} messages`);
  return res.json({ deleted });
};

const deleteMessage = (req, res) => {
  if (!store.removeById(req.params.id)) return res.status(404).json({ error: 'not found' });
  return res.status(204).end();
};

const health = (_req, res) => {
  res.json({
    ok: true,
    service: 'fake-messaging',
    channels: ['sms', 'email', 'whatsapp'],
    stored: store.size(),
  });
};

module.exports = { listMessages, listEnvironments, getMessage, getRawMessage, getAttachment, deleteMessages, deleteMessage, health };
