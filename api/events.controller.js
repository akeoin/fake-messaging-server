'use strict';

const { bus } = require('../lib/events');
const { info } = require('../lib/log');

/** SSE stream — push message:created / messages:cleared to the inbox UI. */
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
  const onCleared = () => send('cleared', { ok: true });

  bus.on('message:created', onCreated);
  bus.on('messages:cleared', onCleared);

  const heartbeat = setInterval(() => {
    res.write(`: ping ${Date.now()}\n\n`);
  }, 25000);

  info('sse', 'client connected');

  req.on('close', () => {
    clearInterval(heartbeat);
    bus.off('message:created', onCreated);
    bus.off('messages:cleared', onCleared);
    info('sse', 'client disconnected');
  });
};

module.exports = { streamMessages };
