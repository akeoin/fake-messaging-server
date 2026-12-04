'use strict';

/**
 * Independent WhatsApp HTTP catcher — POST /whatsapp/send
 * Left open so external tools can push without browser cookies.
 */

const crypto = require('crypto');
const config = require('../lib/config');
const store = require('../lib/store');
const { info, warn, mask } = require('../lib/log');

const asString = (value) => String(value ?? '').trim();

/** One request must not be able to flood (and so evict) the whole inbox. */
const MAX_RECIPIENTS = 50;

const validateSend = (body) => {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'JSON body required' };
  }

  // contactNumbers / senderNumber: Brevo's shape, as message-service's Brevo provider sends it.
  const rawTo = body.to ?? body.recipient ?? body.phone ?? body.contactNumbers;
  const toList = Array.isArray(rawTo)
    ? rawTo.map(asString).filter(Boolean)
    : rawTo
      ? [asString(rawTo)]
      : [];

  if (!toList.length) {
    return { ok: false, error: 'to is required (string or string[])' };
  }
  if (toList.length > MAX_RECIPIENTS) {
    return { ok: false, error: `at most ${MAX_RECIPIENTS} recipients per request` };
  }

  const from = asString(body.from ?? body.sender ?? body.senderNumber ?? '');
  const text = asString(body.body ?? body.text ?? body.message ?? '');
  const template = asString(body.template ?? body.templateName ?? body.templateId ?? '');
  const params =
    body.params && typeof body.params === 'object' && !Array.isArray(body.params)
      ? body.params
      : undefined;

  if (!text && !template) {
    return { ok: false, error: 'body or template is required' };
  }

  return {
    ok: true,
    data: { toList, from, text, template, params, meta: body.meta },
  };
};

const acceptWhatsApp = (req, res) => {
  const validated = validateSend(req.body);
  if (!validated.ok) {
    warn('whatsapp', 'rejected', { error: validated.error });
    return res.status(400).json({ error: validated.error });
  }

  const { toList, from, text, template, params, meta } = validated.data;
  const messageIds = [];

  for (const to of toList) {
    const messageId = `wa-${Date.now()}-${to.slice(-4) || 'x'}`;
    const record = store.push({
      channel: 'whatsapp',
      contentType: template ? 'template' : 'text',
      from: from || null,
      to,
      body: text || null,
      template: template || null,
      params: params || null,
      // Caller's meta kept apart: it must not spoof server-set fields (systemId, cc, attachments).
      meta: { transport: 'http', ...(meta ? { client: meta } : {}) },
      messageId,
    });
    messageIds.push(messageId);
    info('whatsapp', 'accepted', {
      id: record.id,
      messageId,
      to: mask(to),
      from: from ? mask(from) : null,
      template: template || null,
      chars: text ? text.length : 0,
    });
  }

  return res.status(201).json({
    ok: true,
    messageId: messageIds[0],
    messageIds,
  });
};

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

/**
 * With WHATSAPP_API_KEY set, the catcher needs it as `api-key` (what message-service's Brevo
 * provider sends) or `Authorization: Bearer`. Mounted before body parsing in app.js, so
 * unauthenticated requests are refused before any JSON is read.
 */
const requireWhatsAppKey = (req, res, next) => {
  if (!config.whatsappApiKey) return next();
  const bearer = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const given = req.get('api-key') || bearer;
  if (given && crypto.timingSafeEqual(sha256(given), sha256(config.whatsappApiKey))) return next();
  return res.status(401).json({ error: 'invalid or missing api-key' });
};

const mountWhatsAppRoutes = (app) => {
  app.post(['/whatsapp/send', '/whatsapp', '/v1/whatsapp/send'], acceptWhatsApp);
};

module.exports = { mountWhatsAppRoutes, acceptWhatsApp, requireWhatsAppKey };
