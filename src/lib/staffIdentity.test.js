import test from 'node:test';
import assert from 'node:assert/strict';
import { isFirebaseUid, staffDisplayName } from './staffIdentity.js';

test('staff labels combine the name, role, and email', () => {
  assert.equal(staffDisplayName({ name: 'Asha Patel', role: 'worker', email: 'asha@example.com' }), 'Asha Patel (Worker) — asha@example.com');
});

test('staff labels fall back to email and never expose Firebase UIDs', () => {
  const uid = 'YgF6U10TyGMHxLs5Q7XbHB2QNSN2';
  assert.equal(isFirebaseUid(uid), true);
  assert.equal(staffDisplayName({ name: uid, role: 'worker', email: '' }), 'Former Staff');
  assert.equal(staffDisplayName({ name: '', role: 'worker', email: 'worker@example.com' }), 'worker@example.com');
});
