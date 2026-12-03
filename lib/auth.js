'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const config = require('./config');

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

// Values anyone can read in this public repo: the .env.example placeholders, and a
// LOGIN_SECRET that was once committed (it is in git history).
const PUBLIC_SECRETS = new Set([
  'change-me-long-random-string',
  'CHANGE_ME_BASE32_TOTP_SECRET',
  'JE6E622XIB3DYQ2YGBXGKSZRM42TYQ3Q',
]);

const assertSecrets = () => {
  if (!config.jwtSecret) throw new Error('JWT_SECRET is required');
  if (!config.loginSecret) throw new Error('LOGIN_SECRET is required');
  if (PUBLIC_SECRETS.has(config.jwtSecret) || PUBLIC_SECRETS.has(config.loginSecret)) {
    throw new Error('JWT_SECRET / LOGIN_SECRET is a public value from this repo: generate new ones');
  }
  if (config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters (openssl rand -hex 32)');
  }
};

/*
 * Weekly TOTP key rotation.
 *
 * LOGIN_SECRET is a master secret that is never scanned. Each week ("key period")
 * gets its own Authenticator seed = HMAC-SHA256(LOGIN_SECRET, period), so rotation
 * needs no storage and survives restarts. Periods start Monday 00:00 UTC, and only
 * the current period's key is accepted: last week's key stops working at the switch.
 * Sessions carry the period they logged in with (`kp`) and end at the same moment.
 */
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const MONDAY_OFFSET_MS = 4 * DAY_MS; // Unix epoch (1970-01-01) was a Thursday

const periodAt = (now) => Math.floor((now - MONDAY_OFFSET_MS) / WEEK_MS);
const periodStart = (period) => period * WEEK_MS + MONDAY_OFFSET_MS;

/** 20-byte seed (hex) for one key period. */
const seedHex = (period) =>
  crypto
    .createHmac('sha256', config.loginSecret)
    .update(`tingg-totp:${period}`)
    .digest('hex')
    .slice(0, 40);

/** Returns the key period the code matched, or null. */
const verifyTotp = (code, now = Date.now()) => {
  assertSecrets();
  const token = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  const period = periodAt(now);
  const ok = speakeasy.totp.verify({
    secret: seedHex(period),
    encoding: 'hex',
    token,
    window: config.totpWindow,
    step: 30,
    time: Math.floor(now / 1000),
  });
  return ok ? period : null;
};

/** Token expiry (seconds): the configured lifetime, but never past its key period's end. */
const expiryFor = (kp, lifetime, fallbackMs) =>
  Math.floor(Math.min(Date.now() + expiresToMs(lifetime, fallbackMs), periodStart(kp + 1)) / 1000);

const signAccess = (kp) => {
  assertSecrets();
  const exp = expiryFor(kp, config.jwtAccessExpires, 3_600_000);
  return jwt.sign({ typ: 'access', kp, exp }, config.jwtSecret);
};

const signRefresh = (kp) => {
  assertSecrets();
  const exp = expiryFor(kp, config.jwtRefreshExpires, 7 * 86_400_000);
  return jwt.sign({ typ: 'refresh', kp, exp }, config.jwtSecret);
};

const verifyToken = (token, expectedTyp) => {
  assertSecrets();
  const payload = jwt.verify(token, config.jwtSecret);
  if (expectedTyp && payload.typ !== expectedTyp) {
    throw new Error('invalid token type');
  }
  if (payload.kp !== periodAt(Date.now())) {
    throw new Error('login key rotated');
  }
  return payload;
};

const cookieOpts = (maxAgeMs) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.cookieSecure,
  path: '/',
  maxAge: maxAgeMs,
});

/** Rough maxAge from expires string like 1h / 7d — good enough for Set-Cookie. */
const expiresToMs = (value, fallbackMs) => {
  const m = String(value || '').match(/^(\d+)([smhd])$/i);
  if (!m) return fallbackMs;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
  return n * mult;
};

const setAuthCookies = (res, accessToken, refreshToken) => {
  res.cookie(
    ACCESS_COOKIE,
    accessToken,
    cookieOpts(expiresToMs(config.jwtAccessExpires, 3_600_000)),
  );
  res.cookie(
    REFRESH_COOKIE,
    refreshToken,
    cookieOpts(expiresToMs(config.jwtRefreshExpires, 7 * 86_400_000)),
  );
};

const clearAuthCookies = (res) => {
  res.clearCookie(ACCESS_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
  res.clearCookie(REFRESH_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
};

const readAccessToken = (req) => {
  if (req.cookies?.[ACCESS_COOKIE]) return req.cookies[ACCESS_COOKIE];
  const auth = String(req.headers.authorization || '');
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
};

const readRefreshToken = (req) => req.cookies?.[REFRESH_COOKIE] || null;

/** Everything a dev needs to add one key period to their Authenticator. */
const enrollment = (period) => {
  assertSecrets();
  const start = periodStart(period);
  const otpauthUrl = speakeasy.otpauthURL({
    secret: seedHex(period),
    encoding: 'hex',
    label: `${config.totpIssuer}:${encodeURIComponent(`${config.totpLabel} ${new Date(start).toISOString().slice(0, 10)}`)}`,
    issuer: config.totpIssuer,
    algorithm: 'sha1',
  });
  return {
    validFrom: new Date(start).toISOString(),
    validUntil: new Date(start + WEEK_MS).toISOString(),
    otpauthUrl,
    secret: new URL(otpauthUrl).searchParams.get('secret'),
  };
};

/** Current and upcoming key, so devs can enroll next week's key before it switches (npm run qr). */
const enrollments = (now = Date.now()) => {
  const period = periodAt(now);
  return { current: enrollment(period), next: enrollment(period + 1) };
};

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  assertSecrets,
  verifyTotp,
  signAccess,
  signRefresh,
  verifyToken,
  setAuthCookies,
  clearAuthCookies,
  readAccessToken,
  readRefreshToken,
  enrollments,
};
