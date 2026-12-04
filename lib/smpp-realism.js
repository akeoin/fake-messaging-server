'use strict';

/**
 * Checks a real SMSC makes on submit_sm and that the plain catcher skips (turned on from the
 * inbox), plus the concatenated-SMS and delivery-receipt formats phones and SMSCs use.
 */

const smpp = require('smpp');

/**
 * Realism settings, changed from the inbox. One set for the whole server: every client of this
 * instance gets them. In memory, like the inbox: a restart turns realism off.
 */
const settings = { enabled: false, maxTps: 0, undeliverable: [] };

/** Applies a settings update from the API; returns an error message, or null when applied. */
const updateSettings = ({ enabled, maxTps, undeliverable } = {}) => {
  if (typeof enabled !== 'boolean') return 'enabled must be true or false';
  if (!Number.isInteger(maxTps) || maxTps < 0 || maxTps > 10_000) {
    return 'maxTps must be a whole number from 0 (no limit) to 10000';
  }
  if (!Array.isArray(undeliverable) || undeliverable.length > 100) {
    return 'undeliverable must be a list of at most 100 numbers';
  }
  const numbers = undeliverable.map((n) => String(n).trim().replace(/^\+/, ''));
  if (numbers.some((n) => !/^\d{6,15}$/.test(n))) return 'undeliverable numbers must be 6-15 digits';
  Object.assign(settings, { enabled, maxTps, undeliverable: [...new Set(numbers)] });
  return null;
};

/** GSM 03.38 extension characters: each takes two septets (escape + char). */
const GSM_EXTENSION = /[\^{}\\[\]~|€\f]/g;

/** Octets the UDH takes, including its length byte; 0 without one. */
const udhOctets = (udh) => (udh?.length ? 1 + udh.reduce((sum, ie) => sum + ie.length, 0) : 0);

/**
 * Whether one short_message is over what fits in a single SMS: 160 septets in GSM 7-bit
 * (data_coding 0 or 1), 140 octets otherwise (UCS-2 = 70 characters). The UDH counts too.
 */
const tooLong = (dataCoding, shortMessage) => {
  const text = shortMessage?.message ?? '';
  const udh = udhOctets(shortMessage?.udh);
  const encoding = (dataCoding || 0) & 0x0f;
  if (encoding === 0 || encoding === 1) {
    const septets = text.length + (String(text).match(GSM_EXTENSION) || []).length;
    return septets + Math.ceil((udh * 8) / 7) > 160;
  }
  const octets = Buffer.isBuffer(text) ? text.length : encoding === 8 ? text.length * 2 : text.length;
  return octets + udh > 140;
};

/** Status a real SMSC would answer for these addresses, or null when they are fine. */
const addressError = ({ source_addr: from, source_addr_ton: fromTon, destination_addr: to }) => {
  if (!/^\+?\d{6,15}$/.test(String(to || '').trim())) return smpp.ESME_RINVDSTADR;
  const source = String(from || '').trim();
  // TON 5 = alphanumeric sender ID (max 11 characters); any other TON needs a number.
  const validSource = fromTon === 5 ? /^[ -~]{1,11}$/.test(source) : /^\+?\d{1,15}$/.test(source);
  return validSource ? null : smpp.ESME_RINVSRCADR;
};

/** { ref, total, seq } from a concatenation UDH element (8- or 16-bit reference), or null. */
const concatPart = (udh) => {
  for (const ie of udh || []) {
    if (ie[0] === 0x00 && ie[1] === 3) return { ref: ie[2], total: ie[3], seq: ie[4] };
    if (ie[0] === 0x08 && ie[1] === 4) return { ref: ie.readUInt16BE(2), total: ie[4], seq: ie[5] };
  }
  return null;
};

/** YYMMDDhhmm, the date format in delivery receipt text. */
const receiptDate = (date) => date.toISOString().replace(/\D/g, '').slice(2, 12);

/**
 * The de-facto (SMPP 3.4 appendix B) delivery receipt text. Plain ASCII, as SMSCs send it: a
 * non-ASCII character from the SMS would make the whole receipt UCS-2 and too long for one PDU.
 */
const receiptText = ({ messageId, delivered, submittedAt, doneAt, text }) =>
  `id:${messageId} sub:001 dlvrd:${delivered ? '001' : '000'} ` +
  `submit date:${receiptDate(submittedAt)} done date:${receiptDate(doneAt)} ` +
  `stat:${delivered ? 'DELIVRD' : 'UNDELIV'} err:${delivered ? '000' : '001'} ` +
  `text:${Array.from(String(text)).slice(0, 20).join('').replace(/[^ -~]/gu, '?')}`;

module.exports = { settings, updateSettings, tooLong, addressError, concatPart, receiptText };
