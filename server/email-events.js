import { db } from './billing.js';
import { getEmailPlanDetails, planActivatedEmail, shouldSkipRecipient } from './mailer.js';

export async function sendPlanActivatedForStore(storeId) {
  const storeRef = db.doc(`stores/${storeId}`);
  const storeSnapshot = await storeRef.get();
  if (!storeSnapshot.exists) return { sent: false, reason: 'store-not-found' };
  const store = storeSnapshot.data() || {};
  const ownerUid = String(store.ownerUid || storeId);
  const ownerSnapshot = await db.doc(`users/${ownerUid}`).get();
  const owner = ownerSnapshot.data() || {};
  const email = String(store.email || owner.email || '').trim();
  if (!email) return { sent: false, reason: 'missing-recipient' };
  if (shouldSkipRecipient(email)) return { sent: false, reason: 'recipient-skipped' };

  const details = getEmailPlanDetails(store, owner);
  const key = `${details.planName}:${details.expiresAt || 'unlimited'}:${details.status}`;
  if (store.planActivationEmailKey === key) return { sent: false, reason: 'already-sent' };

  const result = await planActivatedEmail(email, store, owner, { updated: Boolean(store.planActivationEmailKey) });
  if (result?.skipped) return { sent: false, reason: result.reason || 'recipient-skipped' };
  await storeRef.set({ planActivationEmailKey: key, planActivationEmailSentAt: new Date() }, { merge: true });
  return { sent: true };
}
