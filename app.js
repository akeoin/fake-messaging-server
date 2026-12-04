'use strict';

/**
 * fake-messaging — independent local receivers
 *
 *   SMPP  :2775  SMS
 *   SMTP  :2525  email
 *   HTTP  :9090  WhatsApp + inbox API (cookie JWT auth)
 *
 * Helmet = security headers. Rate limits = express-rate-limit (not helmet).
 */

try {
  require('fs').accessSync('.env');
  const lines = require('fs').readFileSync('.env', 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
} catch {
  // no .env
}

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const cors = require('cors');

const { startSmpp } = require('./server/smpp');
const { startSmtp } = require('./server/smtp');
const { startHttp } = require('./server/http');
const { assertSecrets } = require('./lib/auth');
const { startQrPoster } = require('./lib/teams-qr');
const { requireWhatsAppKey } = require('./server/whats-app');
const config = require('./lib/config');

assertSecrets();

// Every catcher must need credentials in production; locally they may stay open (warned).
const openCatchers = config.openCatchers();
if (openCatchers.length && process.env.NODE_ENV === 'production') {
  throw new Error(`refusing to start, open catchers:\n  - ${openCatchers.join('\n  - ')}`);
}
openCatchers.forEach((problem) => console.warn(`[warn] open catcher: ${problem}`));

const app = express();

// Coolify / Traefik / reverse-proxy: trust X-Forwarded-* for secure cookies & host
app.set('trust proxy', 1);

// Security headers (helmet) — rate limits via express-rate-limit below
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  }),
);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (config.corsOrigins.includes(origin) || config.corsOrigins.includes('*')) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: true,
  }),
);
const isWhatsAppCatcher = (req) =>
  req.method === 'POST' && (req.path.startsWith('/whatsapp') || req.path.startsWith('/v1/whatsapp'));

// The WhatsApp catcher gets its own, higher per-IP limit (each request ≤ 50 recipients).
// Before the key check, so wrong keys are limited too.
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 3000,
    skip: (req) => !isWhatsAppCatcher(req),
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
// WhatsApp catcher key is checked before any body is parsed.
app.use(['/whatsapp', '/v1/whatsapp'], requireWhatsAppKey);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Global rate limit (not the WhatsApp catcher: message-service bulk sends go far past 300/min)
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 300,
    skip: isWhatsAppCatcher,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);


// Tighter limit on PIN login
app.use(
  '/auth/login',
  rateLimit({
    windowMs: 60_000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'too many login attempts' },
  }),
);

// Global cap on failed logins: the TOTP is shared, so guessing must be bounded across all
// clients too (X-Forwarded-For can be forged when the port is reached without the proxy).
app.use(
  '/auth/login',
  rateLimit({
    windowMs: 15 * 60_000,
    max: 50,
    keyGenerator: () => 'all-clients',
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'too many login attempts' },
  }),
);

console.log('fake-messaging starting…');
console.log(`  SMPP  :${config.smppPort}  (system_id=${config.smppSystemId})`);
console.log(`  SMTP  :${config.smtpPort}`);
console.log(
  `  HTTP  :${config.httpPort}  POST /auth/login · GET /messages (max ${config.maxMessages})`,
);

startSmpp();
startSmtp();
startHttp(app);
startQrPoster();
