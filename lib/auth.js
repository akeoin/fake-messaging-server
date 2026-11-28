'use strict';

const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const config = require('./config');

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

const assertSecrets = () => {
  if (!config.jwtSecret) throw new Error('JWT_SECRET is required');
  if (!config.loginSecret) throw new Error('LOGIN_SECRET is required');
};

const verifyTotp = (code) => {
  assertSecrets();
  const token = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return false;
  return speakeasy.totp.verify({
    secret: config.loginSecret,
    encoding: 'base32',
    token,
    window: config.totpWindow,
    step: 30,
  });
};

const signAccess = () => {
  assertSecrets();
  return jwt.sign({ typ: 'access' }, config.jwtSecret, {
    expiresIn: config.jwtAccessExpires,
  });
};

const signRefresh = () => {
  assertSecrets();
  return jwt.sign({ typ: 'refresh' }, config.jwtSecret, {
    expiresIn: config.jwtRefreshExpires,
  });
};

const verifyToken = (token, expectedTyp) => {
  assertSecrets();
  const payload = jwt.verify(token, config.jwtSecret);
  if (expectedTyp && payload.typ !== expectedTyp) {
    throw new Error('invalid token type');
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

const otpauthUrl = () => {
  assertSecrets();
  return speakeasy.otpauthURL({
    secret: config.loginSecret,
    encoding: 'base32',
    label: `${config.totpIssuer}:${config.totpLabel}`,
    issuer: config.totpIssuer,
    algorithm: 'sha1',
  });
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
  otpauthUrl,
};
