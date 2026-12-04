'use strict';

/** Print the current and next Authenticator key (derived from LOGIN_SECRET) as QR codes. */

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
const { enrollments } = require('../lib/auth');

if (process.argv.includes('--post')) {
  require('../lib/teams-qr')
    .postKeys()
    .then(() => console.log('Posted the current and next key to Teams'))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
} else {
  const { current, next } = enrollments();
  for (const [title, key] of [['Current key', current], ['Next key', next]]) {
    console.log(`\n${title}: valid ${key.validFrom} → ${key.validUntil}`);
    console.log(key.otpauthUrl);
    console.log(`Manual entry key: ${key.secret}`);
    qrcode.generate(key.otpauthUrl, { small: true });
  }
}
