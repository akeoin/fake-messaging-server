'use strict';

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters';
process.env.LOGIN_SECRET = 'test-master-secret';

const test = require('node:test');
const assert = require('node:assert');
const { nextPostAt } = require('../lib/teams-qr');

// Default 15-day keys switch at 2026-12-07 and 2026-12-22 00:00 UTC.
const POST = Date.parse('2026-12-04T09:00:00Z'); // 3 days before the 12-07 switch

test('posts at 09:00 UTC three days before the next key switch', () => {
  assert.strictEqual(nextPostAt(Date.parse('2026-11-25T00:00:00Z')), POST);
  assert.strictEqual(nextPostAt(POST - 1), POST);
});

test('at or after the post time, waits for the switch after that', () => {
  const NEXT = Date.parse('2026-12-19T09:00:00Z');
  assert.strictEqual(nextPostAt(POST), NEXT);
  assert.strictEqual(nextPostAt(Date.parse('2026-12-06T23:59:59Z')), NEXT);
  assert.strictEqual(nextPostAt(Date.parse('2026-12-07T00:00:00Z')), NEXT);
});
