'use strict';

const { readAccessToken, verifyToken } = require('../lib/auth');

const requireAuth = (req, res, next) => {
  try {
    const token = readAccessToken(req);
    if (!token) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    req.auth = verifyToken(token, 'access');
    return next();
  } catch {
    return res.status(401).json({ error: 'unauthorized' });
  }
};

module.exports = { requireAuth };
