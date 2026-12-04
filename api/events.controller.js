'use strict';

const { bus } = require('../lib/events');
const { info } = require('../lib/log');

/** SSE stream — push message:created / messages:deleted to the inbox UI. */
const streamMessages = (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const send = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  send('ready', { ok: true, at: new Date().toISOString() });

  const onCreated = (message) => send('message', message);
  const onDeleted = () => send('deleted', { ok: true });

  bus.on('message:created', onCreated);
  bus.on('messages:deleted', onDeleted);

  const heartbeat = setInterval(() => {
    res.write(`: ping ${Date.now()}\n\n`);
  }, 25000);

  // End the stream when the access token expires; the inbox re-authenticates and reconnects.
  // Without this a stream opened once would keep delivering messages after logout or expiry.
  const expiresIn = Math.min(Math.max(req.auth.exp * 1000 - Date.now(), 0), 2 ** 31 - 1);
  const expiry = setTimeout(() => res.end(), expiresIn);

  info('sse', 'client connected');

  req.on('close', () => {
    clearInterval(heartbeat);
    clearTimeout(expiry);
    bus.off('message:created', onCreated);
    bus.off('messages:deleted', onDeleted);
    info('sse', 'client disconnected');
  });
};

module.exports = { streamMessages };
