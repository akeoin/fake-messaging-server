'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createConnectionLimiter, createFailureLimiter } = require('../lib/limits');

test('connection limiter caps per IP and in total, and frees slots on close', () => {
  const limiter = createConnectionLimiter({ perIp: 2, total: 3 });
  assert.ok(limiter.tryOpen('a'));
  assert.ok(limiter.tryOpen('a'));
  assert.ok(!limiter.tryOpen('a'), 'third from the same IP refused');
  assert.ok(limiter.tryOpen('b'));
  assert.ok(!limiter.tryOpen('c'), 'server full');
  limiter.close('a');
  assert.ok(limiter.tryOpen('c'), 'slot freed');
  limiter.close('zz'); // unknown IP: no effect, no negative counts
  assert.ok(!limiter.tryOpen('d'));
});

test('failure limiter blocks an IP after max failures until the window ends', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const limiter = createFailureLimiter({ max: 3, windowMs: 1000 });
  for (let i = 0; i < 3; i += 1) limiter.fail('a');
  assert.ok(limiter.blocked('a'));
  assert.ok(!limiter.blocked('b'));
  t.mock.timers.tick(1001);
  assert.ok(!limiter.blocked('a'), 'unblocked after the window');
});

test('clients are grouped by IPv4 address or IPv6 /64', () => {
  const { ipKey } = require('../lib/limits');
  assert.strictEqual(ipKey('::ffff:10.0.0.1'), '10.0.0.1');
  assert.strictEqual(ipKey('10.0.0.1'), '10.0.0.1');
  assert.strictEqual(ipKey('2001:db8:0:1::42'), ipKey('2001:0db8:0000:0001:ffff:1:2:3'));
  assert.notStrictEqual(ipKey('2001:db8:0:1::1'), ipKey('2001:db8:0:2::1'));
  assert.strictEqual(ipKey('::1'), '0:0:0:0::/64');
});
