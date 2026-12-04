'use strict';

/**
 * Fill a running Tingg with sample messages over the real transports:
 * for every ENVIRONMENTS entry an email, an SMS (over its SMPP login) and a WhatsApp,
 * plus a few senders that belong to no environment. The inbox is in memory, so re-run
 * after each restart:  npm run seed
 */

const net = require('net');
const path = require('path');
const smpp = require('smpp');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // no .env: rely on the process environment
}

const { parseEnvironments } = require('../lib/environments');

const host = '127.0.0.1';
const smtpPort = Number(process.env.SMTP_PORT) || 2525;
const smppPort = Number(process.env.SMPP_PORT) || 2775;
const httpPort = Number(process.env.HTTP_PORT) || 9090;
const sharedLogin = {
  systemId: process.env.SMPP_SYSTEM_ID || 'test',
  password: process.env.SMPP_PASSWORD || 'test',
};
const sharedSmtp = process.env.SMTP_USERNAME
  ? { username: process.env.SMTP_USERNAME, password: process.env.SMTP_PASSWORD || '' }
  : null;
const environments = parseEnvironments(process.env.ENVIRONMENTS, {
  smppSystemId: sharedLogin.systemId,
  smtpUsername: sharedSmtp?.username,
});
/** Mirrors the server: once any SMTP login is configured, mail needs one. */
const smtpLoginRequired = Boolean(sharedSmtp) || environments.some((env) => env.smtp);

/** Minimal SMTP client: one command per server reply. */
const sendEmail = (from, to, subject, text, { html = false, cc = null, contentType = null, login = null } = {}) =>
  new Promise((resolve, reject) => {
    const address = (from.match(/<([^>]+)>/) || [null, from])[1];
    const commands = [
      'EHLO seed',
      ...(login ? [`AUTH PLAIN ${Buffer.from(`\0${login.username}\0${login.password}`).toString('base64')}`] : []),
      `MAIL FROM:<${address}>`,
      `RCPT TO:<${to}>`,
      ...(cc ? [`RCPT TO:<${cc}>`] : []),
      'DATA',
      [
        `From: ${from}`,
        `To: ${to}`,
        ...(cc ? [`Cc: ${cc}`] : []),
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        'MIME-Version: 1.0',
        `Content-Type: ${contentType || `text/${html ? 'html' : 'plain'}; charset=utf-8`}`,
        '',
        // SMTP dot-stuffing: a line starting with "." is sent as ".."
        text.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..'),
        '.',
      ].join('\r\n'),
      'QUIT',
    ];
    const sock = net.connect(smtpPort, host);
    let reply = '';
    sock.on('data', (chunk) => {
      reply += chunk;
      const last = reply.trimEnd().split('\r\n').pop();
      if (!/^\d{3} /.test(last)) return; // multi-line reply not finished
      reply = '';
      if (/^[45]/.test(last)) {
        sock.destroy();
        reject(new Error(`SMTP: ${last}`));
        return;
      }
      const next = commands.shift();
      if (next) sock.write(`${next}\r\n`);
    });
    sock.on('close', resolve);
    sock.on('error', reject);
  });

const sendSms = (login, from, to, text) =>
  new Promise((resolve, reject) => {
    const session = smpp.connect(`smpp://${host}:${smppPort}`);
    session.on('error', reject);
    session.bind_transceiver({ system_id: login.systemId, password: login.password }, (bind) => {
      if (bind.command_status !== 0) {
        session.close();
        reject(new Error(`SMPP bind "${login.systemId}" rejected`));
        return;
      }
      session.submit_sm({ source_addr: from, destination_addr: to, short_message: text }, () => {
        session.close();
        resolve();
      });
    });
  });

const sendWhatsApp = async (from, to, text) => {
  const res = await fetch(`http://${host}:${httpPort}/whatsapp/send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.WHATSAPP_API_KEY ? { 'api-key': process.env.WHATSAPP_API_KEY } : {}),
    },
    body: JSON.stringify({ from, to, text }),
  });
  if (!res.ok) throw new Error(`WhatsApp: HTTP ${res.status}`);
};

const approvalHtml = (envName) => `<!doctype html>
<html><head><meta name="viewport" content="width=device-width">
<style>
  body { margin: 0; background: #f4f6f8; font-family: Arial, sans-serif; color: #1f2933; }
  .card { max-width: 560px; margin: 32px auto; background: #fff; border-radius: 8px; overflow: hidden; }
  .top { background: #0b5394; color: #fff; padding: 20px 28px; font-size: 20px; font-weight: bold; }
  .content { padding: 24px 28px; line-height: 1.6; }
  .btn { display: inline-block; background: #0b5394; color: #fff; padding: 10px 18px; border-radius: 4px; text-decoration: none; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  td { border-bottom: 1px solid #e4e7eb; padding: 8px 0; }
</style></head>
<body><div class="card">
  <div class="top">Credit Product Policy approved</div>
  <div class="content">
    <p>Hello Admin,</p>
    <p>The credit product policy for <b>Dev Two Saccos</b> on <b>${envName}</b> has been approved.</p>
    <table>
      <tr><td>Product</td><td>Emergency Loan</td></tr>
      <tr><td>Interest</td><td>1.2% per month</td></tr>
      <tr><td>Approved by</td><td>Board of Directors</td></tr>
    </table>
    <p><a class="btn" href="https://example.com/policies/42">Review policy</a></p>
    <script>document.body.innerHTML = 'scripts must not run here'</script>
  </div>
</div></body></html>`;

// 1×1 PNG, used as an attachment and as an inline (cid:) image.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqGeoBwADhQGAWjR9awAAAABJRU5ErkJggg==';
const BOUNDARY = 'seed-boundary-42';

/** multipart/mixed: HTML body with an inline image + CSV, PNG and HTML attachments. */
const attachmentsMime = () => {
  const part = (headers, body) => `--${BOUNDARY}\r\n${headers.join('\r\n')}\r\n\r\n${body}`;
  const b64 = (text) => Buffer.from(text).toString('base64');
  return [
    part(['Content-Type: text/html; charset=utf-8'],
      '<p>Hi, the <b>November reports</b> are attached.</p><p>Logo: <img src="cid:logo@seed" width="24" height="24" alt="logo"></p>'),
    part(['Content-Type: image/png', 'Content-Transfer-Encoding: base64', 'Content-ID: <logo@seed>', 'Content-Disposition: inline; filename="logo.png"'], PNG),
    part(['Content-Type: text/csv; name="loans-november.csv"', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="loans-november.csv"'],
      b64('member,loan,amount\nM001,Emergency,5000\nM002,Development,120000\n')),
    part(['Content-Type: image/png; name="chart.png"', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="chart.png"'], PNG),
    part(['Content-Type: text/html; name="open-me.html"', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="open-me.html"'],
      b64('<script>alert("this must download, not run in the inbox")</script>')),
    `--${BOUNDARY}--`,
  ].join('\r\n');
};

const main = async () => {
  let sent = 0;
  const run = async (label, fn) => {
    await fn();
    sent += 1;
    console.log(`  ✓ ${label}`);
  };

  for (const env of environments) {
    console.log(`${env.name}:`);
    const login = env.smtp || sharedSmtp;
    if (env.email && smtpLoginRequired && !login) {
      console.log('  - emails skipped: SMTP needs a login and this environment has none');
    } else if (env.email) {
      await run(`email from ${env.email}`, () =>
        sendEmail(`"Wakandi ${env.name}" <${env.email}>`, 'member@example.com',
          `[${env.name}] Your login code`, `Your one-time code is 482913. It expires in 5 minutes.`, { login }));
      await run(`email from ${env.email}`, () =>
        sendEmail(`"Wakandi ${env.name}" <${env.email}>`, 'treasurer@example.com',
          `[${env.name}] Monthly statement ready`, 'Your SACCO statement for November is ready to download.', { login }));
      await run(`HTML email from ${env.email}`, () =>
        sendEmail(`"Wakandi ${env.name}" <${env.email}>`, 'admin@example.com',
          `[${env.name}] Credit Product Policy has been approved`, approvalHtml(env.name),
          { html: true, cc: 'audit@example.com', login }));
    }
    if (env.smpp) {
      await run(`SMS over SMPP login "${env.smpp.systemId}" (sender WAKANDI)`, () =>
        sendSms(env.smpp, 'WAKANDI', '+254700000001',
          `[${env.name}] Your loan of KES 5,000 has been approved.`));
    }
    if (env.whatsapp) {
      await run(`WhatsApp from ${env.whatsapp}`, () =>
        sendWhatsApp(env.whatsapp, '+254700000002', `[${env.name}] Your contribution of KES 1,200 was received.`));
    }
  }

  console.log('not in any environment:');
  const otherEmails = !smtpLoginRequired || sharedSmtp;
  if (!otherEmails) console.log('  - emails skipped: SMTP needs a login; set SMTP_USERNAME / SMTP_PASSWORD');
  if (otherEmails) await run('email from alerts@partner.example.com', () =>
    sendEmail('"Partner Alerts" <alerts@partner.example.com>', 'ops@example.com',
      'Settlement file delivered', 'The daily settlement file was delivered at 06:00.', { login: sharedSmtp }));
  if (otherEmails) await run('email with attachments from reports@partner.example.com', () =>
    sendEmail('"Partner Reports" <reports@partner.example.com>', 'finance@example.com',
      'November reports (3 attachments)', attachmentsMime(),
      { contentType: `multipart/mixed; boundary="${BOUNDARY}"`, login: sharedSmtp }));
  if (otherEmails) await run('email from noreply@staging.example.com', () =>
    sendEmail('noreply@staging.example.com', 'qa@example.com',
      'Password reset', 'Use this link to reset your password: https://staging.example.com/reset', { login: sharedSmtp }));
  await run(`SMS over shared login "${sharedLogin.systemId}" (sender INFOSMS)`, () =>
    sendSms(sharedLogin, 'INFOSMS', '+254700000003', 'Reminder: your meeting starts at 10:00.'));
  await run('WhatsApp from +19990000000', () =>
    sendWhatsApp('+19990000000', '+254700000004', 'Hello from an unconfigured WhatsApp sender.'));

  console.log(`\nSent ${sent} messages. Open http://localhost:${httpPort}`);
};

main().catch((err) => {
  console.error(`seed failed: ${err.message}`);
  process.exit(1);
});
