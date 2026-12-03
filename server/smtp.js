'use strict';

const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const config = require('../lib/config');
const store = require('../lib/store');
const { info, warn, mask } = require('../lib/log');

/** Larger emails are refused (552) so one sender can't exhaust memory. */
const MAX_EMAIL_BYTES = 25 * 1024 * 1024;

const startSmtp = () => {
  const server = new SMTPServer({
    // Nodemailer in local/test often has no real auth; accept plain + no auth.
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    banner: 'fake-messaging SMTP',
    size: MAX_EMAIL_BYTES,
    // Each connection may buffer up to MAX_EMAIL_BYTES: cap concurrent senders.
    maxClients: 10,

    onConnect(session, callback) {
      info('smtp', 'client connected', {
        remote: session.remoteAddress,
      });
      callback();
    },

    onAuth(auth, session, callback) {
      // Accept any username/password for local testing.
      callback(null, { user: auth.username || 'anonymous' });
    },

    onMailFrom(address, session, callback) {
      if (!address?.address) {
        return callback(new Error('Missing MAIL FROM'));
      }
      callback();
    },

    onRcptTo(address, session, callback) {
      if (!address?.address) {
        return callback(new Error('Missing RCPT TO'));
      }
      callback();
    },

    onData(stream, session, callback) {
      const chunks = [];
      stream.on('data', (chunk) => {
        if (!stream.sizeExceeded) chunks.push(chunk);
      });
      stream.on('error', (err) => callback(err));
      stream.on('end', () => {
        if (stream.sizeExceeded) {
          warn('smtp', 'rejected: message too large', { limit: MAX_EMAIL_BYTES });
          const err = new Error('Message exceeds fixed maximum message size');
          err.responseCode = 552;
          return callback(err);
        }
        const raw = Buffer.concat(chunks);
        simpleParser(raw)
          .then((parsed) => {
            const from =
              parsed.from?.text ||
              session.envelope?.mailFrom?.address ||
              '';
            const toList =
              (parsed.to?.value || []).map((a) => a.address).filter(Boolean) ||
              [];
            const envelopeTo = (session.envelope?.rcptTo || [])
              .map((r) => r.address)
              .filter(Boolean);
            const recipients = toList.length ? toList : envelopeTo;
            const subject = parsed.subject || '';
            const body = parsed.html || parsed.text || '';

            if (!recipients.length) {
              warn('smtp', 'rejected: no recipients');
              return callback(new Error('No recipients'));
            }

            const messageId =
              parsed.messageId ||
              `<fake-${Date.now()}@fake-messaging.local>`;

            const html = parsed.html || null;
            const attachments = (parsed.attachments || []).map((a, i) => ({
              filename: a.filename || `attachment-${i + 1}`,
              contentType: a.contentType || 'application/octet-stream',
              size: a.content.length,
              content: a.content,
            }));
            const text = parsed.text || '';
            const record = store.push({
              channel: 'email',
              contentType: html ? 'html' : 'text',
              from,
              to: recipients,
              subject,
              body: text || (html ? null : body),
              html,
              messageId,
              meta: {
                transport: 'smtp',
                cc: parsed.cc?.text || null,
                attachments: attachments.map(({ content, ...file }) => file),
              },
              raw,
              files: attachments,
            });

            info('smtp', 'mail accepted', {
              id: record.id,
              messageId,
              from: mask(from, 8),
              to: recipients.map((r) => mask(r, 8)),
            });

            callback();
          })
          .catch((err) => {
            warn('smtp', 'parse failed', { error: err?.message || String(err) });
            callback(err);
          });
      });
    },
  });

  server.on('error', (err) => {
    warn('smtp', 'server error', { error: err?.message || String(err) });
  });

  server.listen(config.smtpPort, () => {
    info('smtp', `listening on :${config.smtpPort}`);
  });

  return server;
};

module.exports = { startSmtp };
