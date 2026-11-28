'use strict';

const store = require('../lib/store');
const { info } = require('../lib/log');

const listMessages = (req, res) => {
  const result = store.list({
    channel: req.query.channel,
    contentType: req.query.contentType,
    q: req.query.q,
    from: req.query.from,
    to: req.query.to,
    limit: req.query.limit,
    offset: req.query.offset,
  });
  res.json(result);
};

const getMessage = (req, res) => {
  const item = store.getById(req.params.id);
  if (!item) return res.status(404).json({ error: 'not found' });
  return res.json({ data: item });
};

const clearMessages = (_req, res) => {
  store.clear();
  info('api', 'inbox cleared');
  res.status(204).end();
};

const health = (_req, res) => {
  res.json({
    ok: true,
    service: 'fake-messaging',
    channels: ['sms', 'email', 'whatsapp'],
    stored: store.size(),
  });
};

module.exports = { listMessages, getMessage, clearMessages, health };
