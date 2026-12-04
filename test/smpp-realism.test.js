'use strict';

process.env.SMPP_PORT = String(30000 + Math.floor(Math.random() * 20000));

const test = require('node:test');
const assert = require('node:assert');
const smpp = require('smpp');
const store = require('../lib/store');
const { startSmpp } = require('../server/smpp');
const { tooLong, updateSettings, receiptText } = require('../lib/smpp-realism');

test('single-SMS limits: 160 GSM septets, 70 UCS-2 characters, UDH included', () => {
  assert.ok(!tooLong(0, { message: 'x'.repeat(160) }));
  assert.ok(tooLong(0, { message: 'x'.repeat(159) + '€' }), 'extension char takes two septets');
  assert.ok(!tooLong(8, { message: '😀'.repeat(35) }));
  assert.ok(tooLong(8, { message: '😀'.repeat(36) }));
  const udh = [Buffer.from([0x00, 0x03, 1, 2, 1])];
  assert.ok(!tooLong(0, { message: 'x'.repeat(153), udh }));
  assert.ok(tooLong(0, { message: 'x'.repeat(154), udh }));
});

test('receipt text stays ASCII whatever the SMS held', () => {
  const now = new Date();
  const text = receiptText({ messageId: '1', delivered: true, submittedAt: now, doneAt: now, text: 'Karibu 😀 êêêêêêêêêêêê' });
  assert.match(text, /^[ -~]+$/);
  assert.match(text, /text:Karibu \? \?{11}$/, 'first 20 characters');
});

test('settings updates are validated', () => {
  assert.match(updateSettings({ enabled: 'yes', maxTps: 0, undeliverable: [] }), /enabled/);
  assert.match(updateSettings({ enabled: true, maxTps: -1, undeliverable: [] }), /maxTps/);
  assert.match(updateSettings({ enabled: true, maxTps: 0, undeliverable: ['abc'] }), /digits/);
  assert.equal(updateSettings({ enabled: false, maxTps: 0, undeliverable: [] }), null);
});

test('realism over a real SMPP session', async (t) => {
  assert.equal(updateSettings({ enabled: true, maxTps: 20, undeliverable: ['+254711111111'] }), null);
  const server = startSmpp();
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  store.remove();

  const session = smpp.connect({ url: `smpp://127.0.0.1:${process.env.SMPP_PORT}` });
  t.after(() => session.destroy());
  const receipts = [];
  session.on('deliver_sm', (pdu) => {
    receipts.push(pdu);
    session.send(pdu.response());
  });
  await new Promise((resolve) =>
    session.bind_transceiver({ system_id: 'test', password: 'test' }, resolve),
  );
  const submit = (fields) =>
    new Promise((resolve) => session.submit_sm({ source_addr: 'WAKANDI', source_addr_ton: 5, ...fields }, resolve));
  const status = async (fields) => (await submit(fields)).command_status;

  assert.equal(await status({ destination_addr: 'abc', short_message: 'hi' }), smpp.ESME_RINVDSTADR);
  assert.equal(
    await status({ destination_addr: '254700000000', source_addr: 'WAKANDI-LONG', short_message: 'hi' }),
    smpp.ESME_RINVSRCADR,
  );
  // 80 emoji encode as UCS-2: over the 70-character limit of one SMS.
  assert.equal(
    await status({ destination_addr: '254700000000', short_message: { message: 'é😀'.repeat(40) } }),
    smpp.ESME_RINVMSGLEN,
  );

  // Two concatenated parts become one inbox message.
  for (const [seq, message] of [[2, 'world'], [1, 'hello ']]) {
    assert.equal(
      await status({ destination_addr: '254700000000', short_message: { udh: Buffer.from([5, 0x00, 3, 7, 2, seq]), message } }),
      smpp.ESME_ROK,
    );
  }
  const joined = store.list().data.find((m) => m.body === 'hello world');
  assert.ok(joined, 'parts joined in order');
  assert.equal(joined.meta.parts, '2/2');

  // Receipts only when asked for: delivered, and UNDELIV for a configured number.
  const ok = await submit({ destination_addr: '254700000000', short_message: 'otp 1234', registered_delivery: 1 });
  const bad = await submit({ destination_addr: '254711111111', short_message: 'otp 5678', registered_delivery: 1 });
  await submit({ destination_addr: '254700000000', short_message: 'no receipt' });
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal(receipts.length, 2);
  const byId = Object.fromEntries(receipts.map((r) => [r.receipted_message_id, r.short_message.message]));
  assert.match(byId[ok.message_id], /stat:DELIVRD err:000/);
  assert.match(byId[bad.message_id], /stat:UNDELIV err:001/);

  // Over the TPS limit within one second: throttled.
  const statuses = await Promise.all(
    Array.from({ length: 25 }, () => status({ destination_addr: '254700000000', short_message: 'burst' })),
  );
  assert.ok(statuses.includes(smpp.ESME_RTHROTTLED));
});
