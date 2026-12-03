import { randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { trialEndForAccount } from '../src/lib/entitlement.js';
import { authenticate, db, FieldValue, handleCors, handleError, requireOwner, respond, Timestamp } from '../server/billing.js';

const normalizeCode = (value) => String(value || '').trim().toUpperCase();
export const validCode = (value) => /^(?:MED-)?[A-Z0-9]{8}$/.test(value);
const FIVE_DAYS = 5 * 86400000;
const codeExpiry = (data) => data?.expiresAt?.toMillis?.() || ((data?.createdAt?.toMillis?.() || 0) + FIVE_DAYS);
export const activeCode = (data, now) => !!data && (!data.status || data.status === 'active') && codeExpiry(data) > now;
export const withinSignupWindow = (creationTime, now) => {
  const created = Date.parse(creationTime);
  return Number.isFinite(created) && created <= now && now < created + FIVE_DAYS;
};
const referralError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

async function ensureReferralCode(uid, rotate = false) {
  const { storeId } = await requireOwner(uid);
  const userRef = db.doc(`users/${uid}`);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = randomBytes(6).toString('hex').slice(0, 8).toUpperCase();
    const result = await db.runTransaction(async (transaction) => {
      const userSnap = await transaction.get(userRef);
      if (!userSnap.exists || userSnap.get('storeId') !== storeId) throw referralError('Your store profile is not ready.', 409);
      const current = normalizeCode(userSnap.get('activeReferralCode'));
      const currentRef = validCode(current) ? db.doc(`referralCodes/${current}`) : null;
      const [currentSnap, candidateSnap, codes, storeSnap, memberSnap] = await Promise.all([
        currentRef ? transaction.get(currentRef) : Promise.resolve(null),
        transaction.get(db.doc(`referralCodes/${candidate}`)),
        transaction.get(db.collection('referralCodes').where('referrerUid', '==', uid)),
        transaction.get(db.doc(`stores/${storeId}`)),
        transaction.get(db.doc(`stores/${storeId}/members/${uid}`)),
      ]);
      if (!storeSnap.exists || storeSnap.get('ownerUid') !== uid || !memberSnap.exists || memberSnap.get('role') !== 'owner' || memberSnap.get('status') !== 'active') throw referralError('Only an active store owner can issue referral codes.', 403);
      const now = Date.now();
      const currentValid = currentSnap?.exists && currentSnap.get('referrerUid') === uid && activeCode(currentSnap.data(), now);
      if (currentValid && !rotate) return { referralCode: current };
      if (candidateSnap.exists) return null;
      const activeCount = codes.docs.filter((code) => activeCode(code.data(), now)).length;
      if (activeCount >= 10) {
        if (currentValid && !rotate) return { referralCode: current };
        throw referralError('You have 10 active codes. Please wait for one to be used or expire before sharing again.', 429);
      }
      const createdAt = Timestamp.fromMillis(now);
      const expiresAt = Timestamp.fromMillis(now + FIVE_DAYS);
      transaction.create(db.doc(`referralCodes/${candidate}`), { code: candidate, uid, referrerUid: uid, referrerStoreId: storeId, createdAt, expiresAt, status: 'active', usedByUid: null });
      transaction.set(userRef, { activeReferralCode: candidate, referralCode: candidate, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      transaction.set(db.doc(`stores/${storeId}`), { activeReferralCode: candidate, referralCode: candidate }, { merge: true });
      return { referralCode: candidate, sharedCode: currentValid ? current : candidate };
    });
    if (result) return result;
  }
  throw referralError('A unique referral code could not be assigned. Retry shortly.', 503);
}

async function recordReferral(uid, rawCode) {
  const code = normalizeCode(rawCode);
  if (!validCode(code)) throw referralError('Enter a valid referral code.');
  const codeRef = db.doc(`referralCodes/${code}`);
  const userRef = db.doc(`users/${uid}`);
  const [initialCode, buyer, account] = await Promise.all([codeRef.get(), userRef.get(), getAuth().getUser(uid)]);
  if (!buyer.exists || !buyer.get('storeId')) throw referralError('Create your store before applying a referral code.', 409);
  const referrerUid = String(initialCode.get('referrerUid') || initialCode.get('uid') || '');
  if (!referrerUid || referrerUid === uid) throw referralError('That referral code is invalid or belongs to your own account.');
  const referrerAccount = await getAuth().getUser(referrerUid).catch(() => null);
  if (!referrerAccount) throw referralError('That referral code is not active.');
  const buyerEmail = String(account.email || '').trim().toLowerCase();
  const referrerEmail = String(referrerAccount?.email || '').trim().toLowerCase();
  if (buyerEmail && referrerEmail && buyerEmail === referrerEmail) throw referralError('You cannot refer your own account.');
  if (!withinSignupWindow(account.metadata.creationTime, Date.now())) throw referralError('Referral codes can only be applied within five days of signup.');
  const storeId = String(buyer.get('storeId'));
  const referralRef = db.doc(`referrals/${referrerUid}__${uid}`);
  const accountLock = db.doc(`referrals/account__${uid}`);
  const storeLock = db.doc(`referrals/store__${storeId}`);
  const referrerRef = db.doc(`users/${referrerUid}`);
  await db.runTransaction(async (transaction) => {
    const [buyerSnap, buyerStore, buyerMember, referrerSnap, codeSnap, referralSnap, accountLockSnap, storeLockSnap] = await Promise.all([
      transaction.get(userRef), transaction.get(db.doc(`stores/${storeId}`)), transaction.get(db.doc(`stores/${storeId}/members/${uid}`)),
      transaction.get(referrerRef), transaction.get(codeRef), transaction.get(referralRef), transaction.get(accountLock), transaction.get(storeLock),
    ]);
    if (!buyerSnap.exists || buyerSnap.get('storeId') !== storeId || !buyerStore.exists || buyerStore.get('ownerUid') !== uid || buyerMember.get('role') !== 'owner' || buyerMember.get('status') !== 'active') throw referralError('Referral attribution requires your own active store.', 403);
    const alreadyCode = normalizeCode(buyerSnap.get('referredByCode') || accountLockSnap.get('code') || storeLockSnap.get('code'));
    if (alreadyCode || buyerSnap.get('referredBy') || buyerStore.get('referredByCode') || accountLockSnap.exists || storeLockSnap.exists) {
      if (alreadyCode === code && buyerSnap.get('referredBy') === referrerUid) return;
      throw referralError('A referral is already linked to this account or store.', 409);
    }
    if (buyerSnap.get('hasPaidSubscription') || buyerSnap.get('razorpayPaymentId')) throw referralError('A referral can only be linked before the first paid subscription.', 409);
    if (!codeSnap.exists || String(codeSnap.get('referrerUid') || codeSnap.get('uid') || '') !== referrerUid || !activeCode(codeSnap.data(), Date.now()) || !referrerSnap.exists || !referrerSnap.get('storeId')) throw referralError('That referral code is expired, used, or invalid.');
    const referrerStoreId = String(referrerSnap.get('storeId'));
    if (referrerStoreId === storeId || (codeSnap.get('referrerStoreId') && codeSnap.get('referrerStoreId') !== referrerStoreId)) throw referralError('You cannot refer your own store.');
    const [referrerStore, referrerMember] = await Promise.all([
      transaction.get(db.doc(`stores/${referrerStoreId}`)), transaction.get(db.doc(`stores/${referrerStoreId}/members/${referrerUid}`)),
    ]);
    if (!referrerStore.exists || referrerStore.get('ownerUid') !== referrerUid || referrerMember.get('role') !== 'owner' || referrerMember.get('status') !== 'active') throw referralError('That referral code is not active.');
    if (referralSnap.exists) throw referralError('A referral is already linked to this account.', 409);
    const profile = buyerSnap.data();
    const lock = { code, ownerUid: referrerUid, referredUid: uid, storeId, createdAt: FieldValue.serverTimestamp() };
    transaction.create(accountLock, lock);
    transaction.create(storeLock, lock);
    transaction.set(userRef, { referredBy: referrerUid, referredByCode: code, referralLinkedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(db.doc(`stores/${storeId}`), { referredByCode: code }, { merge: true });
    transaction.set(codeRef, { status: 'used', usedByUid: uid, usedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.create(referralRef, {
      referrerUid, referrerCode: code, referredUid: uid, referredUserId: uid,
      referredName: String(profile.displayName || profile.name || buyerEmail.split('@')[0] || 'Store owner'),
      referredEmail: buyerEmail, referredStoreName: String(buyerStore.get('name') || profile.storeName || 'My Store'),
      referredStoreId: storeId, status: 'pending', pointsAwarded: 1, rewardEligible: false,
      createdAt: FieldValue.serverTimestamp(), linkedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(db.doc(`referralStats/${referrerUid}`), { joinedCount: FieldValue.increment(1), joinedPoints: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { recorded: true, referralCode: code };
}

async function createOwnStore(uid, requestBody) {
  const userRef = db.doc(`users/${uid}`);
  const storeRef = db.doc(`stores/${uid}`);
  const memberRef = db.doc(`stores/${uid}/members/${uid}`);
  const settingsRef = db.doc(`stores/${uid}/settings/general`);
  const account = await getAuth().getUser(uid);
  const email = String(account.email || '').trim().toLowerCase();
  const createdAtMillis = Date.parse(account.metadata.creationTime);
  const createdAt = Timestamp.fromMillis(Number.isFinite(createdAtMillis) ? createdAtMillis : Date.now());
  const expiresAt = Timestamp.fromMillis(createdAt.toMillis() + 7 * 86400000);
  const storeName = String(requestBody.storeName || '').trim().slice(0, 120) || 'My Store';
  const storeType = requestBody.storeType === 'retail' ? 'retail' : 'pharmacy';
  await db.runTransaction(async (transaction) => {
    const [userSnap, storeSnap, memberSnap, settingsSnap] = await Promise.all([
      transaction.get(userRef), transaction.get(storeRef), transaction.get(memberRef), transaction.get(settingsRef),
    ]);
    const ownerUid = storeSnap.get('ownerUid');
    const ownerEmail = String(storeSnap.get('ownerEmail') || storeSnap.get('email') || '').trim().toLowerCase();
    if (storeSnap.exists && ownerUid && ownerUid !== uid && !(account.emailVerified && email && ownerEmail === email)) {
      throw Object.assign(new Error('The existing store ownership could not be verified.'), { statusCode: 403 });
    }
    if (memberSnap.exists && (memberSnap.get('status') !== 'active' || memberSnap.get('role') !== 'owner')) {
      throw Object.assign(new Error('This account has an existing membership that cannot be replaced.'), { statusCode: 409 });
    }
    const trial = {
      status: 'Active', plan: '7 Days Free Trial', planName: '7 Days Free Trial',
      planType: 'trial', durationDays: 7, price: 0, createdAt, expiryDate: expiresAt, subscriptionEndsAt: expiresAt,
    };
    transaction.set(userRef, {
      ...(!userSnap.exists ? { email, storeName, storeType, ...trial } : {}),
      storeId: uid, activeStoreId: uid, role: 'owner', migrationStatus: 'complete', updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(storeRef, {
      ...(!storeSnap.exists ? { name: storeName, storeType, ...trial, migrationStatus: 'complete' } : {}),
      ownerUid: uid,
    }, { merge: true });
    if (!memberSnap.exists) transaction.create(memberRef, {
      uid, email, role: 'owner', status: 'active', joinedAt: FieldValue.serverTimestamp(),
    });
    if (!settingsSnap.exists) transaction.create(settingsRef, { storeName, storeType, phone: '', address: '', gstin: '', dlNumber: '' });
  });
  return { storeId: uid };
}

async function ensureTrialEntitlement(uid) {
  const { storeId } = await requireOwner(uid);
  const account = await getAuth().getUser(uid);
  const startedAt = Date.parse(account.metadata.creationTime);
  const now = Date.now();
  const expiresAt = trialEndForAccount(account.metadata.creationTime, now);
  if (!expiresAt) return;
  const entitlementRef = db.doc(`storeEntitlements/${storeId}`);
  await db.runTransaction(async (transaction) => {
    const [entitlement, store, member] = await Promise.all([
      transaction.get(entitlementRef), transaction.get(db.doc(`stores/${storeId}`)),
      transaction.get(db.doc(`stores/${storeId}/members/${uid}`)),
    ]);
    if (!store.exists || store.get('ownerUid') !== uid || !member.exists
      || member.get('status') !== 'active' || member.get('role') !== 'owner') {
      throw Object.assign(new Error('Your store ownership could not be verified.'), { statusCode: 403 });
    }
    if (!entitlement.exists) transaction.create(entitlementRef, {
      ownerUid: uid, source: 'trial', status: 'active', plan: '7 Days Free Trial',
      startedAt: Timestamp.fromMillis(startedAt), expiresAt: Timestamp.fromMillis(expiresAt),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

async function getReferralDashboard(uid) {
  const { userSnap } = await requireOwner(uid);
  const { referralCode } = await ensureReferralCode(uid);
  const referralQuery = db.collection('referrals').where('referrerUid', '==', uid);
  const [statsSnap, referralsSnap, countSnap, account] = await Promise.all([
    db.doc(`referralStats/${uid}`).get(),
    referralQuery.limit(100).get(),
    referralQuery.count().get(),
    getAuth().getUser(uid),
  ]);
  const referrals = await Promise.all(referralsSnap.docs.map(async (entry) => {
    const data = entry.data();
    const referredUid = String(data.referredUid || data.referredUserId || '');
    const [profileSnap, storeSnap] = referredUid ? await Promise.all([
      db.doc(`users/${referredUid}`).get(),
      data.referredStoreId ? db.doc(`stores/${data.referredStoreId}`).get() : Promise.resolve(null),
    ]) : [null, null];
    const profile = profileSnap?.data() || {};
    const store = storeSnap?.data() || {};
    const email = String(data.referredEmail || profile.email || '').trim();
    const displayName = String(data.referredName || profile.displayName || profile.name || email.split('@')[0] || 'Former User');
    return {
      id: entry.id,
      name: displayName,
      email,
      storeName: String(data.referredStoreName || store.name || profile.storeName || 'Store unavailable'),
      status: ['verified', 'subscribed', 'claimed'].includes(data.status) ? 'claimed' : 'pending',
      pointsAwarded: Number(data.pointsAwarded || 0),
      createdAt: data.createdAt?.toMillis?.() || data.linkedAt?.toMillis?.() || data.verifiedAt?.toMillis?.() || null,
    };
  }));
  const stats = statsSnap.exists ? statsSnap.data() : {};
  const joinedPoints = Number(stats.joinedPoints || referrals.reduce((total, referral) => total + referral.pointsAwarded, 0));
  return respondPayload({
    referralCode,
    appliedCode: String(userSnap.get('referredByCode') || ''),
    canApplyReferral: !userSnap.get('referredByCode') && !userSnap.get('referredBy') && !userSnap.get('hasPaidSubscription') && withinSignupWindow(account.metadata.creationTime, Date.now()),
    referrals,
    total: countSnap.data().count,
    joinedPoints,
    verified: Number(stats.qualifiedPurchases ?? stats.qualifiedMonthly ?? 0),
    rewardMonthsEarned: Number(stats.rewardMonthsEarned || 0),
    rewardMonthsApplied: Number(stats.rewardMonthsApplied || 0),
  });
}

function respondPayload(payload) {
  return payload;
}

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return respond(res, 405, { error: 'Method not allowed.' });
  }
  try {
    const uid = await authenticate(req);
    if (req.method === 'GET') {
      const payload = await getReferralDashboard(uid);
      return respond(res, 200, payload);
    }
    const action = String(req.body?.action || 'attribute');
    if (action === 'ensure-trial') {
      await ensureTrialEntitlement(uid);
      return respond(res, 200, { success: true });
    }
    if (action === 'create-own-store') {
      const result = await createOwnStore(uid, req.body || {});
      return respond(res, 200, result);
    }
    if (action === 'rotate') return respond(res, 200, await ensureReferralCode(uid, true));
    if (action !== 'attribute') return respond(res, 400, { error: 'Choose a valid referral action.' });
    return respond(res, 200, await recordReferral(uid, req.body?.referralCode));
  } catch (error) {
    return handleError(res, error);
  }
}
