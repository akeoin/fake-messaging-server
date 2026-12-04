'use strict';

process.env.STORE_MAX_MB = '1';
process.env.MAX_MESSAGES = '5';

const test = require('node:test');
const assert = require('node:assert');
const store = require('../lib/store');

const email = (i, kb) => ({
  channel: 'email',
  from: `s${i}@example.com`,
  to: 'a@example.com',
  body: 'x'.repeat(kb * 1024),
  raw: Buffer.alloc(kb * 1024),
});

test('evicts the oldest messages past the byte budget or the count cap', () => {
  store.remove();
  const ids = [300, 300, 300, 300].map((kb, i) => store.push(email(i, kb)).id);
  // ~600 KB each (body + raw) against a 1 MB budget: only the newest one fits.
  assert.strictEqual(store.size(), 1);
  assert.ok(store.bytesUsed() <= 1024 * 1024);
  assert.strictEqual(store.getRaw(ids[0]), null, 'evicted message loses its raw source');
  assert.notStrictEqual(store.getRaw(ids[3]), null);

  store.remove();
  for (let i = 0; i < 8; i += 1) store.push(email(i, 1));
  assert.strictEqual(store.size(), 5);
  store.remove();
  assert.strictEqual(store.bytesUsed(), 0);
});

test('deletes one message or what a filter matches, freeing its memory', () => {
  store.remove();
  const [a, b] = [0, 1].map((i) => store.push(email(i, 1)).id);
  store.push({ channel: 'sms', from: 'WAKANDI', to: '1', body: 'hi' });

  assert.ok(store.removeById(a));
  assert.ok(!store.removeById(a), 'already gone');
  assert.strictEqual(store.getRaw(a), null);

  assert.strictEqual(store.remove({ channel: 'email' }), 1, 'only the filtered messages');
  assert.strictEqual(store.getRaw(b), null);
  assert.deepStrictEqual(store.list().data.map((m) => m.channel), ['sms']);
  assert.strictEqual(store.remove(), 1);
  assert.strictEqual(store.bytesUsed(), 0);
});

test('addresses lists every distinct sender and recipient, sorted', () => {
  store.remove();
  store.push({ channel: 'email', from: 'Bob <b@example.com>', to: ['x@example.com', 'a@example.com'], body: '' });
  store.push({ channel: 'email', from: 'a@example.com', to: 'x@example.com', body: '' });
  store.push({ channel: 'sms', from: 'WAKANDI', to: '+254700000001', body: '' });
  assert.deepStrictEqual(store.addresses(), {
    from: ['a@example.com', 'b@example.com', 'wakandi'], // senders come back lowercased
    to: ['+254700000001', 'a@example.com', 'x@example.com'],
  });
  store.remove();
});
