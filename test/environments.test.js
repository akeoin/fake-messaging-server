'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseEnvironments, isFromEnvironment, isUnassignedFrom } = require('../lib/environments');

const json = (environments) => JSON.stringify({ environments });
const [dev1, dev2] = parseEnvironments(
  json([
    {
      name: 'dev1',
      email: 'NoReply@dev1.example.com',
      whatsapp: '+10000000001',
      smpp: { systemId: 'dev1', password: 'secret1' },
    },
    { name: 'dev2', email: 'noreply@dev2.example.com', smtp: { username: 'dev2', password: 'mailpw2' } },
  ]),
  { smppSystemId: 'test', smtpUsername: 'shared' },
);

test('parses the ENVIRONMENTS JSON and rejects bad config', () => {
  assert.deepStrictEqual(dev1, {
    name: 'dev1',
    email: 'noreply@dev1.example.com',
    whatsapp: '10000000001',
    smpp: { systemId: 'dev1', password: 'secret1' },
    smtp: null,
  });
  assert.strictEqual(dev2.smpp, null);
  assert.deepStrictEqual(dev2.smtp, { username: 'dev2', password: 'mailpw2' });
  assert.throws(() => parseEnvironments(json([{ name: 'a', smtp: { username: 'a' } }])), /needs "username" and "password"/);
  assert.throws(
    () => parseEnvironments(json([{ name: 'a', smtp: { username: 'x', password: 'p' } }, { name: 'b', smtp: { username: 'x', password: 'q' } }])),
    /SMTP username "x" is already in use/,
  );
  assert.throws(() => parseEnvironments(json([{ name: 'a', smtp: { username: 'shared', password: 'p' } }]), { smtpUsername: 'shared' }), /already in use/);
  assert.deepStrictEqual(parseEnvironments(''), []);
  assert.throws(() => parseEnvironments('{nope'), /valid JSON/);
  assert.throws(() => parseEnvironments('[]'), /must look like/);
  assert.throws(() => parseEnvironments(json([{ email: 'a@b.c' }])), /needs a "name"/);
  assert.throws(() => parseEnvironments(json([{ name: 'a' }, { name: 'a' }])), /duplicate/);
  assert.throws(() => parseEnvironments(json([{ name: 'a', smpp: { systemId: 'a' } }])), /needs "systemId" and "password"/);
  assert.throws(() => parseEnvironments(json([{ name: 'a', smpp: { systemId: 'a', password: '123456789' } }])), /≤ 8/);
  assert.throws(
    () => parseEnvironments(json([{ name: 'a', smpp: { systemId: 'x', password: 'p' } }, { name: 'b', smpp: { systemId: 'x', password: 'q' } }])),
    /already in use/,
  );
  assert.throws(() => parseEnvironments(json([{ name: 'a', smpp: { systemId: 'test', password: 'p' } }]), { smppSystemId: 'test' }), /already in use/);
});

test('email and WhatsApp match the exact sender', () => {
  const email = (from) => isFromEnvironment({ channel: 'email', from }, dev1);
  assert.ok(email('"Dev 1" <noreply@dev1.example.com>'));
  assert.ok(email('NOREPLY@dev1.example.com'));
  assert.ok(!email('other@dev1.example.com'));
  assert.ok(!email('noreply@dev10.example.com'));

  assert.ok(isFromEnvironment({ channel: 'whatsapp', from: '+10000000001' }, dev1));
  assert.ok(isFromEnvironment({ channel: 'whatsapp', from: '10000000001' }, dev1), 'Brevo sends digits only');
  assert.ok(!isFromEnvironment({ channel: 'whatsapp', from: '+100000000010' }, dev1));
  assert.ok(!isFromEnvironment({ channel: 'whatsapp', from: null }, dev1));
  assert.ok(!isFromEnvironment({ channel: 'whatsapp', from: '' }, dev2));
});

test('SMS match the SMPP login, not the sender ID', () => {
  const sms = (systemId, env = dev1) =>
    isFromEnvironment({ channel: 'sms', from: 'WAKANDI', meta: { systemId } }, env);
  assert.ok(sms('dev1'));
  assert.ok(!sms('test'));
  assert.ok(!sms('dev10'));
  assert.ok(!sms('dev1', dev2), 'environment without an SMPP login matches no SMS');
});

test('other-sender filter only shows messages that belong to no environment', () => {
  const envs = [dev1, dev2];
  const unassigned = (msg, sender) => isUnassignedFrom(msg, sender, envs);
  assert.ok(unassigned({ channel: 'email', from: 'Partner <alerts@partner.example.com>' }, 'alerts@partner.example.com'));
  assert.ok(!unassigned({ channel: 'email', from: 'noreply@dev1.example.com' }, 'noreply@dev1.example.com'));
  assert.ok(unassigned({ channel: 'sms', from: 'WAKANDI', meta: { systemId: 'test' } }, 'wakandi'));
  assert.ok(!unassigned({ channel: 'sms', from: 'WAKANDI', meta: { systemId: 'dev1' } }, 'wakandi'));
});

test('email: an environment with an SMTP login is matched by login, not by From', () => {
  const mail = (from, smtpUser) => ({ channel: 'email', from, meta: { smtpUser } });
  assert.ok(isFromEnvironment(mail('anyone@else.example.com', 'dev2'), dev2));
  assert.ok(!isFromEnvironment(mail('noreply@dev2.example.com', 'shared'), dev2), 'a forged From is not enough');
  assert.ok(!isFromEnvironment(mail('noreply@dev2.example.com', null), dev2));
  // dev1 has no SMTP login: still matched by its sender address.
  assert.ok(isFromEnvironment(mail('noreply@dev1.example.com', 'shared'), dev1));
});
