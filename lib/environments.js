'use strict';

/**
 * Dev environments for the inbox "environment" filter, from the ENVIRONMENTS env var:
 *
 *   ENVIRONMENTS={"environments":[{"name":"dev1","email":"noreply@dev1.example.com",
 *     "whatsapp":"+10000000001","smpp":{"systemId":"dev1","password":"secret1"}}]}
 *
 * A message belongs to an environment when:
 *   - email:    the sender address is exactly `email` (case-insensitive)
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

/** `reservedSystemId` is the shared SMPP_SYSTEM_ID login, which no environment may reuse. */
const parseEnvironments = (raw, reservedSystemId = '') => {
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
  const systemIds = new Set([reservedSystemId].filter(Boolean));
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
    return {
      name,
      email: String(env.email ?? '').trim().toLowerCase(),
      whatsapp: digits(env.whatsapp),
      smpp,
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
  const sender = senderOf(msg);
  if (!sender) return false;
  return sender === (msg.channel === 'email' ? env.email : env.whatsapp);
};

/** Messages from `sender` that belong to no environment — the "other senders" filter. */
const isUnassignedFrom = (msg, sender, environments) =>
  senderOf(msg) === sender && !environments.some((env) => isFromEnvironment(msg, env));

module.exports = { parseEnvironments, senderOf, isFromEnvironment, isUnassignedFrom };
