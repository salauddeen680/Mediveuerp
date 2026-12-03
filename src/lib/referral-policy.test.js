import test from 'node:test';
import assert from 'node:assert/strict';
import { activeCode, validCode, withinSignupWindow } from '../../api/referral-dashboard.js';

const day = 86400000;
const timestamp = (value) => ({ toMillis: () => value });

test('short and existing MED codes are accepted, but malformed codes are rejected', () => {
  assert.equal(validCode('A1B2C3D4'), true);
  assert.equal(validCode('MED-A1B2C3D4'), true);
  assert.equal(validCode('A1B2C3D'), false);
  assert.equal(validCode('../A1B2C3D4'), false);
});

test('issued codes stay valid until expiry and cannot be reused', () => {
  const code = { status: 'active', createdAt: timestamp(day), expiresAt: timestamp(6 * day) };
  assert.equal(activeCode(code, 5 * day), true);
  assert.equal(activeCode(code, 6 * day), false);
  assert.equal(activeCode({ ...code, status: 'used' }, 2 * day), false);
  assert.equal(activeCode({ createdAt: timestamp(day) }, 2 * day), true);
  assert.equal(activeCode({ createdAt: timestamp(day) }, 6 * day), false);
});

test('signup window expires exactly five days after account creation', () => {
  const creation = new Date(day).toISOString();
  assert.equal(withinSignupWindow(creation, day), true);
  assert.equal(withinSignupWindow(creation, 6 * day - 1), true);
  assert.equal(withinSignupWindow(creation, 6 * day), false);
  assert.equal(withinSignupWindow(creation, 0), false);
  assert.equal(withinSignupWindow('invalid', day), false);
});
