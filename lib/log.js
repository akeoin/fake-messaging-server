'use strict';

const mask = (value, keep = 4) => {
  const s = String(value ?? '');
  if (s.length <= keep) return s;
  return `${'*'.repeat(s.length - keep)}${s.slice(-keep)}`;
};

const info = (channel, message, meta = {}) => {
  console.log(`[${channel}] ${message}`, Object.keys(meta).length ? meta : '');
};

const warn = (channel, message, meta = {}) => {
  console.warn(`[${channel}] ${message}`, Object.keys(meta).length ? meta : '');
};

module.exports = { info, warn, mask };
