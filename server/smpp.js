'use strict';

const smpp = require('smpp');
const config = require('../lib/config');
const store = require('../lib/store');
const { info, warn, mask } = require('../lib/log');
const { createConnectionLimiter, createFailureLimiter } = require('../lib/limits');
const { settings: realism, tooLong, addressError, concatPart, receiptText } = require('../lib/smpp-realism');

// One client must not exhaust sockets or guess passwords forever.
const connections = createConnectionLimiter({ perIp: 10, total: 200 });
const failedBinds = createFailureLimiter({ max: 10, windowMs: 15 * 60_000 });
/** A session that hasn't bound by then is closed. */
const BIND_TIMEOUT_MS = 10_000;
/** Realism: how long after submit_sm the delivery receipt goes out. */
const RECEIPT_DELAY_MS = 1_000;
/** Parts of a long SMS still missing this long after the first one are stored as they are. */
const PART_WAIT_MS = 60_000;

/** systemId → sessions bound as receiver or transceiver, which can take delivery receipts. */
const receivers = new Map();
/** systemId → { second, count } of submit_sm, for the realism TPS limit. */
const submitsThisSecond = new Map();
/** Long-SMS parts waiting for the rest, by login, addresses and reference. */
const pendingParts = new Map();

const extractText = (shortMessage) => {
  if (shortMessage == null) return '';
  if (typeof shortMessage === 'string') return shortMessage;
  if (Buffer.isBuffer(shortMessage)) return shortMessage.toString('utf8');
  if (typeof shortMessage === 'object' && shortMessage.message != null) {
    return String(shortMessage.message);
  }
  return String(shortMessage);
};

const throttled = (systemId) => {
  if (!realism.maxTps) return false;
  const second = Math.floor(Date.now() / 1000);
  const slot = submitsThisSecond.get(systemId);
  if (slot?.second !== second) {
    submitsThisSecond.set(systemId, { second, count: 1 });
    return false;
  }
  slot.count += 1;
  return slot.count > realism.maxTps;
};

const storeSms = ({ from, to, body, messageId, systemId, parts }) => {
  const record = store.push({
    channel: 'sms',
    contentType: 'text',
    from,
    to,
    body,
    messageId,
    meta: { systemId, transport: 'smpp', ...parts },
  });
  info('smpp', 'submit_sm accepted', {
    id: record.id,
    messageId,
    from,
    to: mask(to),
    chars: body.length,
    ...parts,
  });
};

/** Stores the parts received so far as one SMS, as a phone shows a concatenated message. */
const flushParts = (key) => {
  const entry = pendingParts.get(key);
  if (!entry) return;
  pendingParts.delete(key);
  clearTimeout(entry.timer);
  const seqs = [...entry.texts.keys()].sort((a, b) => a - b);
  storeSms({
    ...entry.sms,
    body: seqs.map((seq) => entry.texts.get(seq)).join(''),
    parts: { parts: `${seqs.length}/${entry.total}`, ...(seqs.length < entry.total && { incomplete: true }) },
  });
};

// ponytail: in-memory, per process; parts split across replicas never join.
const collectPart = (part, text, sms) => {
  const key = [sms.systemId, sms.from, sms.to, part.ref, part.total].join('|');
  let entry = pendingParts.get(key);
  if (!entry) {
    entry = { sms, total: part.total, texts: new Map() };
    entry.timer = setTimeout(() => flushParts(key), PART_WAIT_MS).unref();
    pendingParts.set(key, entry);
  }
  entry.texts.set(part.seq, text);
  if (entry.texts.size >= part.total) flushParts(key);
};

/** Delivery receipt as deliver_sm to a receiver of the same login, like an SMSC routes it. */
const sendReceipt = (systemId, { messageId, from, to, text, delivered, submittedAt }) => {
  const session = [...(receivers.get(systemId) || [])].find((s) => !s.closed);
  if (!session) {
    // ponytail: dropped, a real SMSC queues it until a receiver binds.
    warn('smpp', 'delivery receipt dropped: no receiver bound', { system_id: systemId, messageId });
    return;
  }
  // Runs in a timer: a throw here would crash the whole server.
  try {
    session.deliver_sm({
      source_addr: to,
      destination_addr: from,
      esm_class: smpp.ESM_CLASS.MC_DELIVERY_RECEIPT,
      short_message: receiptText({ messageId, delivered, submittedAt, doneAt: new Date(), text }),
      receipted_message_id: messageId,
      message_state: delivered ? 2 : 5, // DELIVERED : UNDELIVERABLE
    });
  } catch (err) {
    warn('smpp', 'delivery receipt failed', { messageId, error: err?.message });
    return;
  }
  info('smpp', 'delivery receipt sent', { messageId, to: mask(to), delivered });
};

const startSmpp = () => {
  const server = smpp.createServer({}, (session) => {
    let bound = false;
    let systemId = null;

    // A parse error leaves the smpp session unable to read: drop it rather than hold its slot.
    session.on('error', (err) => {
      warn('smpp', 'session error', { error: err?.message || String(err) });
      session.destroy();
    });
    /** close() only half-closes; a client that never closes its side would keep the slot. */
    const shut = () => {
      session.close();
      setTimeout(() => session.destroy(), 5_000).unref();
    };

    const ip = session.socket?.remoteAddress || 'unknown';
    if (failedBinds.blocked(ip) || !connections.tryOpen(ip)) {
      warn('smpp', 'connection refused', { remote: ip });
      session.socket.destroy();
      return;
    }
    const bindTimer = setTimeout(() => {
      if (!bound) session.destroy();
    }, BIND_TIMEOUT_MS);
    session.on('close', () => {
      clearTimeout(bindTimer);
      connections.close(ip);
      receivers.get(systemId)?.delete(session);
    });

    const handleBind = (pdu) => {
      session.pause();
      const id = String(pdu.system_id || '').trim();
      const password = String(pdu.password || '');

      if (!id) {
        warn('smpp', 'bind rejected: missing system_id');
        session.send(
          pdu.response({ command_status: smpp.ESME_RINVSYSID }),
        );
        shut();
        return;
      }

      const validLogin =
        (id === config.smppSystemId && password === config.smppPassword) ||
        config.environments.some(
          (env) => env.smpp?.systemId === id && env.smpp.password === password,
        );
      if (!validLogin) {
        failedBinds.fail(ip);
        warn('smpp', 'bind rejected: bad credentials', { system_id: id });
        session.send(
          pdu.response({ command_status: smpp.ESME_RINVPASWD }),
        );
        shut();
        return;
      }

      bound = true;
      systemId = id;
      if (pdu.command !== 'bind_transmitter') {
        if (!receivers.has(id)) receivers.set(id, new Set());
        receivers.get(id).add(session);
      }
      info('smpp', 'bound', { system_id: id, command: pdu.command });
      session.send(pdu.response());
      session.resume();
    };

    session.on('bind_transceiver', handleBind);
    session.on('bind_transmitter', handleBind);
    session.on('bind_receiver', handleBind);

    session.on('submit_sm', (pdu) => {
      if (!bound) {
        warn('smpp', 'submit_sm before bind');
        session.send(pdu.response({ command_status: smpp.ESME_RINVBNDSTS }));
        return;
      }

      const to = String(pdu.destination_addr || '').trim();
      const from = String(pdu.source_addr || '').trim();
      // A long text may come in the message_payload TLV with an empty short_message.
      const text = extractText(pdu.short_message) || extractText(pdu.message_payload);

      if (!to) {
        warn('smpp', 'submit_sm rejected: missing destination_addr');
        session.send(pdu.response({ command_status: smpp.ESME_RINVDSTADR }));
        return;
      }

      if (!text) {
        warn('smpp', 'submit_sm rejected: empty short_message', {
          to: mask(to),
        });
        session.send(pdu.response({ command_status: smpp.ESME_RSUBMITFAIL }));
        return;
      }

      if (realism.enabled) {
        const status =
          (throttled(systemId) && smpp.ESME_RTHROTTLED) ||
          addressError(pdu) ||
          (!pdu.message_payload && tooLong(pdu.data_coding, pdu.short_message) && smpp.ESME_RINVMSGLEN);
        if (status) {
          warn('smpp', 'submit_sm rejected (realism)', { status, from, to: mask(to) });
          session.send(pdu.response({ command_status: status }));
          return;
        }
      }

      const messageId = `smpp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      session.send(
        pdu.response({
          message_id: messageId,
          command_status: smpp.ESME_ROK,
        }),
      );

      const sms = { from, to, messageId, systemId };
      const part = concatPart(pdu.short_message?.udh);
      if (part && part.total > 1) collectPart(part, text, sms);
      else storeSms({ ...sms, body: text });

      // registered_delivery bits 0-1: 1 = receipt always, 2 = receipt on failure only.
      const wanted = (pdu.registered_delivery || 0) & 0x03;
      const delivered = !realism.undeliverable.includes(to.replace(/^\+/, ''));
      if (realism.enabled && (wanted === 1 || (wanted === 2 && !delivered))) {
        const receipt = { messageId, from, to, text, delivered, submittedAt: new Date() };
        setTimeout(() => sendReceipt(systemId, receipt), RECEIPT_DELAY_MS).unref();
      }
    });

    session.on('enquire_link', (pdu) => {
      session.send(pdu.response());
    });

    session.on('unbind', (pdu) => {
      info('smpp', 'unbind', { system_id: systemId });
      // Nothing is accepted after unbind (not even a new bind) while the socket closes.
      bound = false;
      receivers.get(systemId)?.delete(session);
      session.pause();
      session.send(pdu.response());
      shut();
    });
  });

  server.listen(config.smppPort, () => {
    info('smpp', `listening on :${config.smppPort}`, {
      system_id: config.smppSystemId,
    });
  });

  return server;
};

module.exports = { startSmpp };
