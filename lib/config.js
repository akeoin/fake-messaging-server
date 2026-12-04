'use strict';

const { parseEnvironments } = require('./environments');

const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const bool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const defaultCors = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:9090',
  'http://127.0.0.1:9090',
];

// Whole days, ≥ 4: the Teams post goes out 3 days before each key switch.
const totpRotationDays = Number(process.env.TOTP_ROTATION_DAYS || 15);
if (!Number.isInteger(totpRotationDays) || totpRotationDays < 4) {
  throw new Error('TOTP_ROTATION_DAYS must be a whole number of days, at least 4');
}

if (Boolean(process.env.SMTP_USERNAME) !== Boolean(process.env.SMTP_PASSWORD)) {
  throw new Error('set SMTP_USERNAME and SMTP_PASSWORD together');
}

module.exports = {
  smppPort: num(process.env.SMPP_PORT, 2775),
  smtpPort: num(process.env.SMTP_PORT, 2525),
  httpPort: num(process.env.HTTP_PORT, 9090),
  smppSystemId: process.env.SMPP_SYSTEM_ID || 'test',
  smppPassword: process.env.SMPP_PASSWORD || 'test',
  /** Shared SMTP login; empty = none. Once any SMTP login exists, SMTP requires one. */
  smtpUsername: (process.env.SMTP_USERNAME || '').trim(),
  smtpPassword: process.env.SMTP_PASSWORD || '',
  /** Required as `api-key` (or Bearer) on the WhatsApp catcher when set. */
  whatsappApiKey: process.env.WHATSAPP_API_KEY || '',
  maxMessages: num(process.env.MAX_MESSAGES, 5000),
  /** In-memory budget for all stored messages (bodies, raw source, attachments). */
  storeMaxBytes: num(process.env.STORE_MAX_MB, 300) * 1024 * 1024,

  jwtSecret: process.env.JWT_SECRET || '',
  loginSecret: process.env.LOGIN_SECRET || '',
  jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES || '1h',
  jwtRefreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  /** TOTP step window (±N periods of 30s). 1 ≈ ±30s covers ~10s clock skew. */
  totpWindow: num(process.env.TOTP_WINDOW, 1),
  /** Days each Authenticator key is valid; a new one starts at 00:00 UTC. */
  totpRotationDays,
  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  totpIssuer: process.env.TOTP_ISSUER || 'Tingg',
  totpLabel: process.env.TOTP_LABEL || 'devs',
  /** Public UI/API origin(s), e.g. https://tingg.example.com — used for CORS. */
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || defaultCors.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .concat(
      process.env.PUBLIC_URL
        ? [(process.env.PUBLIC_URL || '').replace(/\/$/, '')]
        : [],
    )
    .filter((v, i, a) => v && a.indexOf(v) === i),
  /** Serve built UI from ui/dist when present (Docker / production). */
  serveUi: bool(process.env.SERVE_UI, true),
  /** Inbox environment filter — see lib/environments.js. */
  environments: parseEnvironments(process.env.ENVIRONMENTS, {
    smppSystemId: process.env.SMPP_SYSTEM_ID || 'test',
    smtpUsername: (process.env.SMTP_USERNAME || '').trim(),
  }),
};

/** Once any SMTP login exists (shared or per environment), SMTP refuses mail without one. */
module.exports.smtpLoginRequired =
  Boolean(module.exports.smtpUsername) || module.exports.environments.some((env) => env.smtp);

/**
 * Catchers that accept messages without credentials. Production refuses to start with any
 * (anyone reaching the port could flood the inbox); elsewhere they are only warned about.
 */
module.exports.openCatchers = () =>
  [
    module.exports.smppPassword === 'test' && 'SMPP_PASSWORD is the public default "test"',
    !module.exports.smtpLoginRequired &&
      'SMTP has no login (set SMTP_USERNAME/SMTP_PASSWORD or environment smtp logins)',
    !module.exports.whatsappApiKey && 'WhatsApp catcher has no key (set WHATSAPP_API_KEY)',
  ].filter(Boolean);
