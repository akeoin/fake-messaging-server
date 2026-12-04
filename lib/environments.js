'use strict';

/**
 * Dev environments for the inbox "environment" filter, from the ENVIRONMENTS env var:
 *
 *   ENVIRONMENTS={"environments":[{"name":"dev1","email":"noreply@dev1.example.com",
 *     "whatsapp":"+10000000001","smpp":{"systemId":"dev1","password":"secret1"}}]}
 *
 * A message belongs to an environment when:
 *   - email:    it arrived over that environment's own SMTP login (`smtp.username`), or —
 *               for environments without one — the sender address is exactly `email`
 *   - SMS:      it arrived over that environment's own SMPP login (`smpp.systemId`)
 *   - WhatsApp: the sender is `whatsapp`, compared by digits (`+254 7…` = `2547…`)
 *
 * SMS can't be matched by sender: message-service sends the SACCO's sender ID, which
 * several environments may share. Each environment's SMPP login is also accepted for bind.
 */

/** WhatsApp numbers compared by digits: `+254 700…` and Brevo's `254700…` are the same sender. */
const digits = (value) => String(value ?? '').replace(/\D/g, '');

// SMPP v3.4 C-octet limits, excluding the NUL terminator.
const MAX_SYSTEM_ID = 15;
const MAX_PASSWORD = 8;

const parseSmpp = (smpp, name) => {
  if (smpp == null) return null;
  const systemId = typeof smpp.systemId === 'string' ? smpp.systemId.trim() : '';
  const password = typeof smpp.password === 'string' ? smpp.password : '';
  if (!systemId || !password) {
    throw new Error(`environment "${name}": smpp needs "systemId" and "password"`);
  }
  if (systemId.length > MAX_SYSTEM_ID || password.length > MAX_PASSWORD) {
    throw new Error(
      `environment "${name}": SMPP allows systemId ≤ ${MAX_SYSTEM_ID} and password ≤ ${MAX_PASSWORD} characters`,
    );
  }
  return { systemId, password };
};

const parseSmtp = (smtp, name) => {
  if (smtp == null) return null;
  const username = typeof smtp.username === 'string' ? smtp.username.trim() : '';
  const password = typeof smtp.password === 'string' ? smtp.password : '';
  if (!username || !password) {
    throw new Error(`environment "${name}": smtp needs "username" and "password"`);
  }
  return { username, password };
};

/**
 * `reserved` holds the shared logins (SMPP_SYSTEM_ID, SMTP_USERNAME), which no environment
 * may reuse: a login must identify exactly one environment.
 */
const parseEnvironments = (raw, reserved = {}) => {
  if (!raw || !String(raw).trim()) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('ENVIRONMENTS must be valid JSON');
  }
  if (!Array.isArray(parsed?.environments)) {
    throw new Error('ENVIRONMENTS must look like {"environments":[{"name":…,"email":…,"smpp":…}]}');
  }
  const names = new Set();
  const systemIds = new Set([reserved.smppSystemId].filter(Boolean));
  const smtpUsers = new Set([reserved.smtpUsername].filter(Boolean));
  return parsed.environments.map((env) => {
    const name = typeof env?.name === 'string' ? env.name.trim() : '';
    if (!name) throw new Error('every ENVIRONMENTS entry needs a "name"');
    if (names.has(name)) throw new Error(`duplicate environment "${name}" in ENVIRONMENTS`);
    names.add(name);
    const smpp = parseSmpp(env.smpp, name);
    if (smpp) {
      if (systemIds.has(smpp.systemId)) {
        throw new Error(`environment "${name}": SMPP systemId "${smpp.systemId}" is already in use`);
      }
      systemIds.add(smpp.systemId);
    }
    const smtp = parseSmtp(env.smtp, name);
    if (smtp) {
      if (smtpUsers.has(smtp.username)) {
        throw new Error(`environment "${name}": SMTP username "${smtp.username}" is already in use`);
      }
      smtpUsers.add(smtp.username);
    }
    return {
      name,
      email: String(env.email ?? '').trim().toLowerCase(),
      whatsapp: digits(env.whatsapp),
      smpp,
      smtp,
    };
  });
};

/**
 * Bare address from an email From line like `"Dev 1" <noreply@dev1.example.com>`.
 * indexOf, not a regex: From is attacker-controlled and `<[^>]+>` backtracks quadratically.
 */
const emailAddress = (from) => {
  const end = from.lastIndexOf('>');
  const start = end === -1 ? -1 : from.lastIndexOf('<', end);
  return (start === -1 ? from : from.slice(start + 1, end)).trim().toLowerCase();
};

/** Normalised sender: bare email address, or the SMS sender ID / WhatsApp number. */
const senderOf = (msg) => {
  if (!msg.from) return '';
  if (msg.channel === 'email') return emailAddress(msg.from);
  if (msg.channel === 'whatsapp') return digits(msg.from) || msg.from.trim().toLowerCase();
  return msg.from.trim().toLowerCase();
};

const isFromEnvironment = (msg, env) => {
  if (msg.channel === 'sms') {
    return Boolean(env.smpp) && msg.meta?.systemId === env.smpp.systemId;
  }
  if (msg.channel === 'email' && env.smtp) return msg.meta?.smtpUser === env.smtp.username;
  const sender = senderOf(msg);
  if (!sender) return false;
  return sender === (msg.channel === 'email' ? env.email : env.whatsapp);
};

/** Messages from `sender` that belong to no environment — the "other senders" filter. */
const isUnassignedFrom = (msg, sender, environments) =>
  senderOf(msg) === sender && !environments.some((env) => isFromEnvironment(msg, env));

module.exports = { parseEnvironments, senderOf, isFromEnvironment, isUnassignedFrom };
