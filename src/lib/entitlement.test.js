import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS, entitlementExtensionStart, hasActiveEntitlement, paymentRecoveryEnd, resolveStoreEntitlement, trialEndForAccount } from './entitlement.js';

test('primary plan fallback is used only when no server entitlement exists', () => {
  const now = 1700000000000;
  const primary = { ownerUid: 'owner', status: 'Active', planType: 'trial', createdAt: { toMillis: () => now - DAY_MS } };
  assert.equal(hasActiveEntitlement(resolveStoreEntitlement(null, primary, null, 'owner', now), now), true);
  assert.equal(hasActiveEntitlement(resolveStoreEntitlement(null, { ...primary, createdAt: { toMillis: () => now - 8 * DAY_MS } }, null, 'owner', now), now), false);
  const invalid = { ownerUid: 'owner', source: 'payment', status: 'inactive', expiresAt: now + DAY_MS };
  assert.equal(resolveStoreEntitlement(invalid, primary, null, 'owner', now), invalid);
  assert.equal(resolveStoreEntitlement(null, { status: 'Suspended' }, null, 'owner', now), null);
});

const now = Date.UTC(2026, 0, 1);
const valid = (source, expiresAt = now + DAY_MS) => ({ source, expiresAt, status: 'active' });

test('only trusted entitlement sources grant active access', () => {
  for (const source of ['trial', 'payment', 'referral', 'admin']) assert.equal(hasActiveEntitlement(valid(source), now), true);
  for (const source of ['legacy', '', undefined]) assert.equal(hasActiveEntitlement(valid(source), now), false);
  assert.equal(hasActiveEntitlement({ plan: 'Lifetime Access', status: 'Active', subscriptionEndsAt: now + 100 * DAY_MS }, now), false);
  assert.equal(hasActiveEntitlement(null, now), false);
});

test('expired, missing and inactive entitlements fail closed', () => {
  assert.equal(hasActiveEntitlement(valid('payment', now), now), false);
  assert.equal(hasActiveEntitlement(valid('trial', now - 1), now), false);
  assert.equal(hasActiveEntitlement({ ...valid('referral'), status: 'revoked' }, now), false);
  assert.equal(hasActiveEntitlement({ ...valid('payment'), expiresAt: null }, now), false);
  assert.equal(hasActiveEntitlement({ ...valid('payment'), lifetime: true, expiresAt: null }, now), false);
  assert.equal(hasActiveEntitlement({ source: 'admin', status: 'active', lifetime: true }, now), true);
});

test('trials use account creation time and cannot restart after seven days', () => {
  assert.equal(trialEndForAccount(new Date(now - DAY_MS).toISOString(), now), now + 6 * DAY_MS);
  assert.equal(trialEndForAccount(new Date(now - 7 * DAY_MS).toISOString(), now), 0);
  assert.equal(trialEndForAccount(new Date(now + 1).toISOString(), now), 0);
  assert.equal(trialEndForAccount('invalid', now), 0);
});

test('payment recovery uses provider capture time and does not revive expired payments', () => {
  assert.equal(paymentRecoveryEnd((now - DAY_MS) / 1000, 30, now), now + 29 * DAY_MS);
  assert.equal(paymentRecoveryEnd((now - 30 * DAY_MS) / 1000, 30, now), 0);
  assert.equal(paymentRecoveryEnd((now + DAY_MS) / 1000, 30, now), 0);
  assert.equal(paymentRecoveryEnd(undefined, 30, now), 0);
});

test('extensions use only trusted active expiry and ignore forged legacy dates', () => {
  assert.equal(entitlementExtensionStart(valid('payment', now + DAY_MS), now), now + DAY_MS);
  assert.equal(entitlementExtensionStart({ plan: 'Yearly', subscriptionEndsAt: now + 365 * DAY_MS }, now), now);
  assert.equal(entitlementExtensionStart(valid('trial', now - DAY_MS), now), now);
  assert.equal(entitlementExtensionStart({ source: 'admin', status: 'active', lifetime: true }, now), now);
  assert.equal(hasActiveEntitlement(valid('payment', { toMillis: () => now + 1 }), now), true);
});
