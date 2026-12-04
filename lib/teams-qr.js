'use strict';

/**
 * Posts the current and next Authenticator key (QR + manual-entry key) to a Teams channel
 * through a Workflows webhook ("Send webhook alerts to a channel"). Used by `npm run qr:post`
 * and, when QR_TEAMS_WEBHOOK_URL is set, by the server 3 days before each key switch.
 */

const zlib = require('zlib');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
const { enrollments, periodAt, periodStart } = require('./auth');
const config = require('./config');
const log = require('./log');

const HOUR_MS = 3_600_000;
// 09:00 UTC three days before the 00:00 UTC key switch (keys last at least 4 days).
const LEAD_MS = 63 * HOUR_MS;

/** Next post time strictly after `now`: 3 days before the upcoming (or following) switch. */
const nextPostAt = (now) => {
  const upcoming = periodStart(periodAt(now) + 1) - LEAD_MS;
  return upcoming > now ? upcoming : periodStart(periodAt(now) + 2) - LEAD_MS;
};

const crc32 = (buf) => {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
};

const pngChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** QR as a PNG data URI, from qrcode-terminal's bundled encoder (no extra dependency). */
const qrPng = (text, scale = 6, quiet = 4) => {
  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = (n + quiet * 2) * scale;
  const raw = Buffer.alloc((size + 1) * size, 255); // 8-bit grayscale rows, each led by filter byte 0
  for (let y = 0; y < size; y++) {
    raw[y * (size + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const r = Math.floor(y / scale) - quiet;
      const c = Math.floor(x / scale) - quiet;
      if (r >= 0 && r < n && c >= 0 && c < n && qr.isDark(r, c)) raw[y * (size + 1) + 1 + x] = 0;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth; colour type 0 (grayscale), the rest stay 0
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
};

/** "Mon 7 Dec 2026, 00:00 UTC" */
const when = (iso) =>
  `${new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })}, ${iso.slice(11, 16)} UTC`;

const teamsCard = ({ current, next }) => ({
  type: 'message',
  attachments: [
    {
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.4',
        body: [
          { type: 'TextBlock', text: '🔐 Tingg login keys', weight: 'Bolder', size: 'Large', wrap: true },
          {
            type: 'TextBlock',
            wrap: true,
            text:
              `Below are the keys to log in to Tingg${config.publicUrl ? ` (${config.publicUrl})` : ''}. ` +
              'Scan a QR code with your Authenticator app (Google Authenticator, Microsoft ' +
              'Authenticator, 1Password, Authy…) or type in its manual entry key, then sign in with ' +
              'the 6-digit code it shows.',
          },
          {
            type: 'TextBlock',
            wrap: true,
            text:
              `The current key stops working on **${when(next.validFrom)}**: add the next key now so ` +
              `you can keep signing in. Keys change every ${config.totpRotationDays} days; delete ` +
              'expired entries from your app.',
          },
          ...[
            ['Current key', current],
            ['Next key', next],
          ].flatMap(([title, key]) => [
            { type: 'TextBlock', text: title, weight: 'Bolder', size: 'Medium', wrap: true, separator: true, spacing: 'Large' },
            { type: 'TextBlock', text: `Valid ${when(key.validFrom)} → ${when(key.validUntil)}`, isSubtle: true, wrap: true },
            { type: 'Image', url: qrPng(key.otpauthUrl), altText: `${title} QR`, size: 'Large' },
            { type: 'TextBlock', text: `Manual entry key: ${key.secret}`, fontType: 'Monospace', wrap: true },
          ]),
          {
            type: 'TextBlock',
            text: '⚠️ Anyone with these keys can read the inbox. Do not share them outside this channel.',
            isSubtle: true,
            wrap: true,
            separator: true,
            spacing: 'Large',
          },
        ],
      },
    },
  ],
});

const postKeys = async (url = process.env.QR_TEAMS_WEBHOOK_URL) => {
  if (!url) throw new Error('QR_TEAMS_WEBHOOK_URL is not set');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(teamsCard(enrollments())),
  });
  if (!res.ok) throw new Error(`Teams webhook failed: ${res.status} ${await res.text()}`);
};

/**
 * Post 3 days before each key switch while the server runs. Waits in steps of at most a day:
 * setTimeout fires at once for delays past ~24.8 days, shorter than a long key period.
 * ponytail: in-process timer; a post is skipped if the server is down at that moment, and
 * each replica posts its own copy. Run one replica, or move to a scheduler if that changes.
 */
const startQrPoster = () => {
  if (!process.env.QR_TEAMS_WEBHOOK_URL) return;
  const schedule = () => {
    const at = nextPostAt(Date.now());
    log.info('teams-qr', `next key post ${new Date(at).toISOString()}`);
    const wait = () => {
      const left = at - Date.now();
      if (left > 0) return setTimeout(wait, Math.min(left, 24 * HOUR_MS)).unref();
      postKeys()
        .then(() => log.info('teams-qr', 'posted keys to Teams'))
        .catch((err) => log.warn('teams-qr', err.message))
        .finally(schedule);
    };
    wait();
  };
  schedule();
};

module.exports = { nextPostAt, qrPng, postKeys, startQrPoster };
