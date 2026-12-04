'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const config = require('../lib/config');
const apiRoutes = require('../api/routes');
const { mountWhatsAppRoutes } = require('./whats-app');
const { info } = require('../lib/log');

const uiDist = path.join(__dirname, '..', 'ui', 'dist');

/** Mount routes and listen. `app` is created in app.js (helmet / rate-limit / cookies). */
const startHttp = (app) => {
  app.use(apiRoutes);
  mountWhatsAppRoutes(app);

  if (config.serveUi && fs.existsSync(path.join(uiDist, 'index.html'))) {
    app.use(express.static(uiDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/auth') || req.path.startsWith('/messages') ||
          req.path.startsWith('/events') || req.path.startsWith('/whatsapp') ||
          req.path.startsWith('/settings') ||
          req.path === '/health') {
        return next();
      }
      return res.sendFile(path.join(uiDist, 'index.html'));
    });
    info('http', `serving UI from ${uiDist}`);
  }

  const server = app.listen(config.httpPort, () => {
    info('http', `API + WhatsApp + UI on :${config.httpPort}`);
  });

  return server;
};

module.exports = { startHttp };
