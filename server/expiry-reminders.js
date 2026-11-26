import { db, FieldValue, millis } from './billing.js';
import { expiredPlanEmail, expiringSoonEmail, inactiveStoreEmail } from './mailer.js';

const DAY = 86400000;
const timeZone = 'Asia/Kolkata';

function localDayKey(value) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function dayDifference(from, to) {
  const [fy, fm, fd] = localDayKey(from).split('-').map(Number);
  const [ty, tm, td] = localDayKey(to).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY);
}

function planExpiry(store) {
  const direct = millis(store.subscriptionEndsAt || store.subscription?.endsAt);
  if (direct) return direct;
  const plan = String(store.plan || '');
  const days = /7\s*days|trial/i.test(plan) ? 7 : /year|2799/i.test(plan) ? 365 : /month|249/i.test(plan) ? 30 : 0;
  const createdAt = millis(store.createdAt);
  return days && createdAt ? createdAt + days * DAY : 0;
}

async function sendOnce(storeRef, sentField, expiryKey, deliver) {
  const claimRef = storeRef;
  const claimField = `${sentField}Claim`;
  const claimUntil = Date.now() + 5 * 60 * 1000;
  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(claimRef);
    const current = snapshot.data() || {};
    if (current[sentField] === expiryKey) return false;
    const claim = current[claimField];
    if (claim?.key === expiryKey && millis(claim.until) > Date.now()) return false;
    transaction.set(claimRef, { [claimField]: { key: expiryKey, until: claimUntil } }, { merge: true });
    return true;
  });
  if (!claimed) return false;

  try {
    await deliver();
    await claimRef.set({
      [sentField]: expiryKey,
      [`${sentField}At`]: FieldValue.serverTimestamp(),
      [claimField]: FieldValue.delete(),
    }, { merge: true });
    return true;
  } catch (error) {
    await claimRef.set({ [claimField]: FieldValue.delete() }, { merge: true }).catch(() => {});
    throw error;
  }
}

async function recipientFor(storeId, store) {
  const ownerUid = String(store.ownerUid || storeId);
  const email = String(store.email || '').trim();
  if (email) return { email, ownerUid };
  const ownerSnapshot = await db.doc(`users/${ownerUid}`).get();
  const owner = ownerSnapshot.data() || {};
  return { email: String(owner.email || '').trim(), ownerUid, owner };
}

async function processStore(snapshot, counts, now) {
  const store = snapshot.data() || {};
  const expiry = planExpiry(store);
  const recipient = await recipientFor(snapshot.id, store);
  if (!recipient.email) return;
  const storeName = store.name || store.storeName || recipient.owner?.storeName || '';

  if (expiry && !/lifetime/i.test(String(store.plan || ''))) {
    const expiryKey = localDayKey(expiry);
    const days = dayDifference(now, expiry);
    const expiryDate = new Date(expiry).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
    if (days === 2) {
      if (await sendOnce(snapshot.ref, 'reminder2DaySent', expiryKey, () => expiringSoonEmail(recipient.email, storeName, 2, expiryDate))) counts.twoDaySent += 1;
    }
    if (days === 1 || days === 0 && expiry > now) {
      if (await sendOnce(snapshot.ref, 'reminder1DaySent', expiryKey, () => expiringSoonEmail(recipient.email, storeName, days, expiryDate))) counts.oneDaySent += 1;
    }
    if (expiry <= now && expiry > now - DAY) {
      if (await sendOnce(snapshot.ref, 'expiredEmailSent', expiryKey, () => expiredPlanEmail(recipient.email, storeName))) counts.expiredSent += 1;
    }
  }

  const lastActive = millis(store.lastActiveAt || recipient.owner?.lastActiveAt || store.createdAt || recipient.owner?.createdAt);
  const stillActive = String(store.status || recipient.owner?.status || 'Active').toLowerCase() === 'active';
  if (stillActive && lastActive && now - lastActive >= 7 * DAY && (!expiry || expiry > now)) {
    const inactivityKey = String(lastActive);
    if (await sendOnce(snapshot.ref, 'inactiveReminderSent', inactivityKey, () => inactiveStoreEmail(recipient.email, storeName))) counts.inactiveSent += 1;
  }
}

export async function runExpiryReminders() {
  const snapshot = await db.collection('stores').get();
  const counts = { scanned: snapshot.size, twoDaySent: 0, oneDaySent: 0, expiredSent: 0, inactiveSent: 0, failed: 0 };
  const now = Date.now();
  const stores = snapshot.docs;
  for (let index = 0; index < stores.length; index += 20) {
    const batch = stores.slice(index, index + 20);
    await Promise.all(batch.map(async (store) => {
      try {
        await processStore(store, counts, now);
      } catch (error) {
        counts.failed += 1;
        console.error('Expiry email failed for store.', { storeId: store.id, code: error?.code || 'email-error' });
      }
    }));
  }
  console.info('Expiry reminder run complete.', counts);
  return counts;
}
