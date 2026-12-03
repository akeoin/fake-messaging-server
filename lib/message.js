'use strict';

const { randomUUID } = require('crypto');

const CHANNELS = new Set(['sms', 'email', 'whatsapp']);

const toArray = (value) => {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  return [String(value).trim()].filter(Boolean);
};

/**
 * Normalize any channel payload into one message entity.
 * @param {object} input
 * @param {'sms'|'email'|'whatsapp'} input.channel
 * @param {'text'|'html'|'template'} [input.contentType]
 */
const createMessage = (input = {}) => {
  const channel = String(input.channel || '').toLowerCase();
  if (!CHANNELS.has(channel)) {
    throw new Error(`Invalid channel: ${input.channel}`);
  }

  const body = input.body != null ? String(input.body) : null;
  const html = input.html != null ? String(input.html) : null;
  const template = input.template != null ? String(input.template) : null;

  let contentType = input.contentType;
  if (!contentType) {
    if (template) contentType = 'template';
    else if (html) contentType = 'html';
    else contentType = 'text';
  }

  return {
    id: randomUUID(),
    receivedAt: new Date().toISOString(),
    channel,
    contentType,
    // Capped: sender text comes from unauthenticated catchers and is parsed on every filter.
    from: input.from != null && String(input.from).trim() ? String(input.from).trim().slice(0, 512) : null,
    to: toArray(input.to),
    subject: input.subject != null ? String(input.subject) : null,
    body,
    html,
    template,
    params: input.params && typeof input.params === 'object' ? input.params : null,
    messageId: input.messageId != null ? String(input.messageId) : null,
    meta: input.meta && typeof input.meta === 'object' ? input.meta : null,
  };
};

module.exports = { createMessage, CHANNELS };
