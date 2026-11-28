'use strict';

/** Print TOTP otpauth URL + terminal QR for LOGIN_SECRET (share with devs). */

try {
  require('fs').accessSync(require('path').join(__dirname, '..', '.env'));
  const lines = require('fs')
    .readFileSync(require('path').join(__dirname, '..', '.env'), 'utf8')
    .split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
} catch {
  // no .env
}

const qrcode = require('qrcode-terminal');
const { otpauthUrl, assertSecrets } = require('../lib/auth');
const config = require('../lib/config');

assertSecrets();
const url = otpauthUrl();

console.log('\nAdd this to Authenticator (all devs share the same secret):\n');
console.log(url);
console.log('\nLOGIN_SECRET:', config.loginSecret);
console.log('\nQR:\n');
qrcode.generate(url, { small: true });
