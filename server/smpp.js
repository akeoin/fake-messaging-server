'use strict';

const smpp = require('smpp');
const config = require('../lib/config');
const store = require('../lib/store');
const { info, warn, mask } = require('../lib/log');

const extractText = (shortMessage) => {
  if (shortMessage == null) return '';
  if (typeof shortMessage === 'string') return shortMessage;
  if (Buffer.isBuffer(shortMessage)) return shortMessage.toString('utf8');
  if (typeof shortMessage === 'object' && shortMessage.message != null) {
    return String(shortMessage.message);
  }
  return String(shortMessage);
};

const startSmpp = () => {
  const server = smpp.createServer({}, (session) => {
    let bound = false;
    let systemId = null;

    session.on('error', (err) => {
      warn('smpp', 'session error', { error: err?.message || String(err) });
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
        session.close();
        return;
      }

      const validLogin =
        (id === config.smppSystemId && password === config.smppPassword) ||
        config.environments.some(
          (env) => env.smpp?.systemId === id && env.smpp.password === password,
        );
      if (!validLogin) {
        warn('smpp', 'bind rejected: bad credentials', { system_id: id });
        session.send(
          pdu.response({ command_status: smpp.ESME_RINVPASWD }),
        );
        session.close();
        return;
      }

      bound = true;
      systemId = id;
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
      const text = extractText(pdu.short_message);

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

      const messageId = `smpp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const record = store.push({
        channel: 'sms',
        contentType: 'text',
        from,
        to,
        body: text,
        messageId,
        meta: { systemId, transport: 'smpp' },
      });

      info('smpp', 'submit_sm accepted', {
        id: record.id,
        messageId,
        from,
        to: mask(to),
        chars: text.length,
      });

      session.send(
        pdu.response({
          message_id: messageId,
          command_status: smpp.ESME_ROK,
        }),
      );
    });

    session.on('enquire_link', (pdu) => {
      session.send(pdu.response());
    });

    session.on('unbind', (pdu) => {
      info('smpp', 'unbind', { system_id: systemId });
      session.send(pdu.response());
      session.close();
    });
  });

  if (config.smppPassword === 'test') {
    warn('smpp', 'SMPP_PASSWORD is the public default "test": anyone who can reach this port can send SMS into the inbox. Set SMPP_PASSWORD or use per-environment logins.');
  }

  server.listen(config.smppPort, () => {
    info('smpp', `listening on :${config.smppPort}`, {
      system_id: config.smppSystemId,
    });
  });

  return server;
};

module.exports = { startSmpp };
