import { db, millis } from './billing.js';
import { planActivatedEmail } from './mailer.js';

const formatDate = (value) => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '';

export async function sendPlanActivatedForStore(storeId) {
  const storeRef = db.doc(`stores/${storeId}`);
  const storeSnapshot = await storeRef.get();
  if (!storeSnapshot.exists) return { sent: false, reason: 'store-not-found' };
  const store = storeSnapshot.data();
  const ownerUid = String(store.ownerUid || storeId);
  const ownerSnapshot = await db.doc(`users/${ownerUid}`).get();
  const owner = ownerSnapshot.data() || {};
  const email = String(store.email || owner.email || '').trim();
  if (!email) return { sent: false, reason: 'missing-recipient' };
  const expiry = millis(store.subscriptionEndsAt || store.subscription?.endsAt || owner.subscriptionEndsAt);
  const plan = String(store.plan || owner.plan || 'Mediveu ERP plan');
  const key = `${plan}:${expiry || 'unlimited'}`;
  if (store.planActivationEmailKey === key) return { sent: false, reason: 'already-sent' };

  await planActivatedEmail(email, store.name || owner.storeName || '', plan, formatDate(expiry));
  await storeRef.set({ planActivationEmailKey: key, planActivationEmailSentAt: new Date() }, { merge: true });
  return { sent: true };
}
