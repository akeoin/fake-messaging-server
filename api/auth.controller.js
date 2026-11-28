'use strict';

const {
  verifyTotp,
  signAccess,
  signRefresh,
  verifyToken,
  setAuthCookies,
  clearAuthCookies,
  readRefreshToken,
  readAccessToken,
} = require('../lib/auth');
const { info, warn } = require('../lib/log');

const login = (req, res) => {
  const code = req.body?.code ?? req.body?.pin ?? req.body?.token;
  if (!verifyTotp(code)) {
    warn('auth', 'login failed: invalid totp');
    return res.status(401).json({ error: 'invalid code' });
  }

  const accessToken = signAccess();
  const refreshToken = signRefresh();
  setAuthCookies(res, accessToken, refreshToken);
  info('auth', 'login ok');

  return res.json({
    ok: true,
    accessToken,
    refreshToken,
  });
};

const refresh = (req, res) => {
  try {
    const token = readRefreshToken(req) || req.body?.refreshToken;
    if (!token) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    verifyToken(token, 'refresh');
    const accessToken = signAccess();
    const refreshToken = signRefresh();
    setAuthCookies(res, accessToken, refreshToken);
    return res.json({ ok: true, accessToken, refreshToken });
  } catch {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'unauthorized' });
  }
};

const logout = (_req, res) => {
  clearAuthCookies(res);
  return res.json({ ok: true });
};

const me = (req, res) => {
  try {
    const token = readAccessToken(req);
    if (!token) return res.status(401).json({ error: 'unauthorized' });
    const payload = verifyToken(token, 'access');
    return res.json({ ok: true, auth: true, exp: payload.exp });
  } catch {
    return res.status(401).json({ error: 'unauthorized' });
  }
};

module.exports = { login, refresh, logout, me };
