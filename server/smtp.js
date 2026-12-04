'use strict';

const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const config = require('../lib/config');
const store = require('../lib/store');
const { info, warn, mask } = require('../lib/log');
const { createFailureLimiter } = require('../lib/limits');

// No connection cap: message-service opens a connection per recipient during bulk sends.
// Instead, a connection that hasn't logged in within LOGIN_DEADLINE_MS is closed, so a
// client without a password can't hold connections open, and password guessing is locked out.
const LOGIN_DEADLINE_MS = 10_000;
const failedLogins = createFailureLimiter({ max: 10, windowMs: 15 * 60_000 });

const refuse = (message) => Object.assign(new Error(message), { responseCode: 421 });

/** Larger emails are refused (552) so one sender can't exhaust memory. */
const MAX_EMAIL_BYTES = 25 * 1024 * 1024;

/** The environment-or-shared login that matches, or null. */
const validLogin = (username, password) =>
  (config.smtpUsername && username === config.smtpUsername && password === config.smtpPassword) ||
  config.environments.some(
    (env) => env.smtp?.username === username && env.smtp.password === password,
  );

/** With any SMTP login configured, unauthenticated mail is refused; otherwise SMTP stays open. */
const loginRequired = config.smtpLoginRequired;

const startSmtp = () => {
  const server = new SMTPServer({
    // Nodemailer in local/test often has no real auth; accept plain + no auth.
    authOptional: !loginRequired,
    // No TLS here (STARTTLS is off), so AUTH has to be allowed over the plain connection.
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    // No reverse DNS per connection: nothing uses the hostname, and the lookup delays onConnect.
    disableReverseLookup: true,
    banner: 'fake-messaging SMTP',
    size: MAX_EMAIL_BYTES,
    // Idle connections are dropped quickly so they can't be used to hold slots.
    socketTimeout: 30_000,

    onConnect(session, callback) {
      const ip = session.remoteAddress;
      if (failedLogins.blocked(ip)) return callback(refuse('Too many failed logins, try later'));
      session.tinggConnectedAt = Date.now();
      info('smtp', 'client connected', {
        remote: session.remoteAddress,
      });
      callback();
    },

    onAuth(auth, session, callback) {
      // Checked here too, not only on connect: AUTH can be retried on one open connection.
      // 421 makes smtp-server close it.
      if (failedLogins.blocked(session.remoteAddress)) {
        return callback(refuse('Too many failed logins, try later'));
      }
      if (!loginRequired) {
        // No SMTP logins configured: accept anything (local testing).
        return callback(null, { user: auth.username || 'anonymous' });
      }
      if (!validLogin(auth.username, auth.password)) {
        failedLogins.fail(session.remoteAddress);
        warn('smtp', 'auth rejected', { username: auth.username });
        return callback(new Error('Invalid username or password'));
      }
      return callback(null, { user: auth.username });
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
                // Set only when the login was checked: it identifies the environment.
                smtpUser: loginRequired ? session.user : null,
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

  // One sweep a second (not a timer per connection) closes connections past the login deadline.
  if (loginRequired) {
    setInterval(() => {
      const cutoff = Date.now() - LOGIN_DEADLINE_MS;
      for (const connection of server.connections) {
        const { user, tinggConnectedAt } = connection.session;
        if (!user && tinggConnectedAt < cutoff) connection.close();
      }
    }, 1000).unref();
  }

  server.on('error', (err) => {
    warn('smtp', 'server error', { error: err?.message || String(err) });
  });

  server.listen(config.smtpPort, () => {
    info('smtp', `listening on :${config.smtpPort}`, { login: loginRequired ? 'required' : 'open' });
  });

  return server;
};

module.exports = { startSmtp };
