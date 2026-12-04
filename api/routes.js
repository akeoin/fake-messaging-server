'use strict';

const { Router } = require('express');
const {
  listMessages,
  listEnvironments,
  getMessage,
  getRawMessage,
  getAttachment,
  deleteMessages,
  deleteMessage,
  health,
} = require('./messages.controller');
const { login, refresh, logout, me } = require('./auth.controller');
const { streamMessages } = require('./events.controller');
const { getSmppSettings, putSmppSettings } = require('./settings.controller');
const { requireAuth } = require('./auth.middleware');

const router = Router();

router.get('/health', health);

router.post('/auth/login', login);
router.post('/auth/refresh', refresh);
router.post('/auth/logout', logout);
router.get('/auth/me', me);

router.get('/events/messages', requireAuth, streamMessages);

router.get('/environments', requireAuth, listEnvironments);
router.get('/messages', requireAuth, listMessages);
router.get('/messages/:id', requireAuth, getMessage);
router.get('/messages/:id/raw', requireAuth, getRawMessage);
router.get('/messages/:id/attachments/:index', requireAuth, getAttachment);
router.delete('/messages', requireAuth, deleteMessages);
router.delete('/messages/:id', requireAuth, deleteMessage);

router.get('/settings/smpp', requireAuth, getSmppSettings);
router.put('/settings/smpp', requireAuth, putSmppSettings);

module.exports = router;
