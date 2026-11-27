import { db, FieldValue, millis } from './billing.js';
import { expiredPlanEmail, expiringSoonEmail, getEmailPlanDetails, inactiveStoreEmail, shouldSkipRecipient } from './mailer.js';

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
    const result = await deliver();
    if (result?.skipped) {
      await claimRef.set({ [claimField]: FieldValue.delete() }, { merge: true });
      return false;
    }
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
  const ownerSnapshot = await db.doc(`users/${ownerUid}`).get();
  const owner = ownerSnapshot.data() || {};
  const email = String(store.email || owner.email || '').trim();
  return { email, owner };
}

async function processStore(snapshot, counts, now) {
  const store = snapshot.data() || {};
  const recipient = await recipientFor(snapshot.id, store);
  if (shouldSkipRecipient(recipient.email)) return;
  const details = getEmailPlanDetails(store, recipient.owner);
  const expiry = details.expiresAt;

  if (expiry && details.planType !== 'lifetime') {
    const expiryKey = localDayKey(expiry);
    const days = dayDifference(now, expiry);
    if (days === 2) {
      if (await sendOnce(snapshot.ref, 'reminder2DaySent', expiryKey, () => expiringSoonEmail(recipient.email, store, recipient.owner, 2))) counts.twoDaySent += 1;
    }
    if (days === 1 || days === 0 && expiry > now) {
      if (await sendOnce(snapshot.ref, 'reminder1DaySent', expiryKey, () => expiringSoonEmail(recipient.email, store, recipient.owner, days))) counts.oneDaySent += 1;
    }
    if (expiry <= now && expiry > now - DAY) {
      if (await sendOnce(snapshot.ref, 'expiredEmailSent', expiryKey, () => expiredPlanEmail(recipient.email, store, recipient.owner))) counts.expiredSent += 1;
    }
  }

  const lastActive = millis(store.lastActiveAt || recipient.owner.lastActiveAt || store.createdAt || recipient.owner.createdAt);
  const stillActive = details.status.toLowerCase() === 'active';
  if (stillActive && lastActive && now - lastActive >= 7 * DAY && (!expiry || expiry > now)) {
    const inactivityKey = String(lastActive);
    if (await sendOnce(snapshot.ref, 'inactiveReminderSent', inactivityKey, () => inactiveStoreEmail(recipient.email, store, recipient.owner))) counts.inactiveSent += 1;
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
