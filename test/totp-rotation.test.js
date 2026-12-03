'use strict';

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters';
process.env.LOGIN_SECRET = 'test-master-secret';

const test = require('node:test');
const assert = require('node:assert');
const speakeasy = require('speakeasy');
const jwt = require('jsonwebtoken');
const { verifyTotp, enrollments, signRefresh, verifyToken } = require('../lib/auth');

const HOUR = 3_600_000;
const MON = Date.parse('2026-12-07T00:00:00Z'); // a Monday: key switch
const codeAt = (key, now) =>
  speakeasy.totp({ secret: key.secret, encoding: 'base32', time: Math.floor(now / 1000) });

test('key periods start Monday 00:00 UTC and last exactly a week', () => {
  const { current, next } = enrollments(MON + HOUR);
  assert.strictEqual(current.validFrom, '2026-12-07T00:00:00.000Z');
  assert.strictEqual(current.validUntil, '2026-12-14T00:00:00.000Z');
  assert.strictEqual(next.validFrom, '2026-12-14T00:00:00.000Z');
  assert.notStrictEqual(current.secret, next.secret);
  assert.match(current.otpauthUrl, /^otpauth:\/\/totp\/Tingg:devs%202026-12-07\?/);
});

test('the old key stops working at the switch; the new key works right away', () => {
  const before = MON - HOUR;
  const oldKey = enrollments(before).current;
  const newKey = enrollments(before).next;

  assert.notStrictEqual(verifyTotp(codeAt(oldKey, before), before), null, 'old key valid before switch');
  assert.strictEqual(verifyTotp(codeAt(oldKey, MON), MON), null, 'old key rejected at switch');
  assert.strictEqual(verifyTotp(codeAt(newKey, before), before), null, 'next key not early');
  assert.notStrictEqual(verifyTotp(codeAt(newKey, MON), MON), null, 'new key valid at switch');
});

test('a session ends when the key it logged in with stops being accepted', () => {
  const { kp } = jwt.decode(signRefresh(verifyTotp(codeAt(enrollments().current, Date.now()))));
  assert.doesNotThrow(() => verifyToken(signRefresh(kp), 'refresh'));
  // Last week's session: expired at the switch (and its key is no longer accepted either).
  assert.throws(() => verifyToken(signRefresh(kp - 1), 'refresh'), /rotated|expired/);
  assert.throws(() => verifyToken(jwt.sign({ typ: 'refresh' }, process.env.JWT_SECRET), 'refresh'), /rotated/);
  const { exp } = jwt.decode(signRefresh(kp));
  assert.ok(exp * 1000 <= Date.parse(enrollments().next.validFrom), 'token never outlives its key');
});
