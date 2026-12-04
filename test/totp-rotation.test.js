'use strict';

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters';
process.env.LOGIN_SECRET = 'test-master-secret';

const test = require('node:test');
const assert = require('node:assert');
const speakeasy = require('speakeasy');
const jwt = require('jsonwebtoken');
const { verifyTotp, enrollments, signRefresh, verifyToken } = require('../lib/auth');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A key switch with the default 15-day keys (counted from Monday 1970-01-05).
const SWITCH = Date.parse('2026-12-07T00:00:00Z');
const codeAt = (key, now) =>
  speakeasy.totp({ secret: key.secret, encoding: 'base32', time: Math.floor(now / 1000) });

test('keys last 15 days by default and switch at 00:00 UTC', () => {
  const { current, next } = enrollments(SWITCH + HOUR);
  assert.strictEqual(current.validFrom, '2026-12-07T00:00:00.000Z');
  assert.strictEqual(current.validUntil, '2026-12-22T00:00:00.000Z');
  assert.strictEqual(next.validFrom, '2026-12-22T00:00:00.000Z');
  assert.strictEqual(enrollments(SWITCH - HOUR).current.validFrom, '2026-11-22T00:00:00.000Z');
  assert.notStrictEqual(current.secret, next.secret);
  assert.match(current.otpauthUrl, /^otpauth:\/\/totp\/Tingg:devs%202026-12-07\?/);
});

test('the old key stops working at the switch; the new key works right away', () => {
  const before = SWITCH - HOUR;
  const oldKey = enrollments(before).current;
  const newKey = enrollments(before).next;

  assert.notStrictEqual(verifyTotp(codeAt(oldKey, before), before), null, 'old key valid before switch');
  assert.strictEqual(verifyTotp(codeAt(oldKey, SWITCH), SWITCH), null, 'old key rejected at switch');
  assert.strictEqual(verifyTotp(codeAt(newKey, before), before), null, 'next key not early');
  assert.notStrictEqual(verifyTotp(codeAt(newKey, SWITCH), SWITCH), null, 'new key valid at switch');
});

test('TOTP_ROTATION_DAYS sets the period, and a different length gives different keys', () => {
  const { execFileSync } = require('child_process');
  const run = (days) =>
    JSON.parse(
      execFileSync(process.execPath, ['-e', `
        const { current } = require('./lib/auth').enrollments(${SWITCH + HOUR});
        console.log(JSON.stringify(current));`], {
        env: { ...process.env, TOTP_ROTATION_DAYS: String(days) },
      }),
    );
  const fourteen = run(14);
  assert.strictEqual(Date.parse(fourteen.validUntil) - Date.parse(fourteen.validFrom), 14 * DAY);
  assert.strictEqual(new Date(fourteen.validFrom).getUTCDay(), 1, '14 days keeps Monday switches');
  assert.notStrictEqual(fourteen.secret, enrollments(SWITCH + HOUR).current.secret);
  assert.throws(() => run(3), /at least 4/);
});

test('a session ends when the key it logged in with stops being accepted', () => {
  const { kp } = jwt.decode(signRefresh(verifyTotp(codeAt(enrollments().current, Date.now()))));
  assert.doesNotThrow(() => verifyToken(signRefresh(kp), 'refresh'));
  // The previous period's session: expired at the switch (and its key is no longer accepted either).
  assert.throws(() => verifyToken(signRefresh(kp - 1), 'refresh'), /rotated|expired/);
  assert.throws(() => verifyToken(jwt.sign({ typ: 'refresh' }, process.env.JWT_SECRET), 'refresh'), /rotated/);
  const { exp } = jwt.decode(signRefresh(kp));
  assert.ok(exp * 1000 <= Date.parse(enrollments().next.validFrom), 'token never outlives its key');
});
