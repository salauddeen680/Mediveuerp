import { randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { trialEndForAccount } from '../src/lib/entitlement.js';
import { authenticate, db, FieldValue, handleCors, handleError, requireOwner, respond, Timestamp } from '../server/billing.js';

const normalizeCode = (value) => String(value || '').trim().toUpperCase();
const validCode = (value) => /^MED-[A-Z0-9]{8}$/.test(value);

async function ensureReferralCode(uid) {
  const userRef = db.doc(`users/${uid}`);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = normalizeCode(randomBytes(5).toString('hex').slice(0, 8));
    const result = await db.runTransaction(async (transaction) => {
      const userSnap = await transaction.get(userRef);
      if (!userSnap.exists || !userSnap.get('storeId')) throw Object.assign(new Error('Your store profile is not ready.'), { statusCode: 409 });
      const storeRef = db.doc(`stores/${userSnap.get('storeId')}`);
      const storeSnap = await transaction.get(storeRef);
      const existingCode = normalizeCode(userSnap.get('referralCode'));
      if (validCode(existingCode)) {
        const existingCodeRef = db.doc(`referralCodes/${existingCode}`);
        const existingCodeSnap = await transaction.get(existingCodeRef);
        if (!existingCodeSnap.exists || existingCodeSnap.get('uid') === uid) {
          const createdAt = existingCodeSnap.exists ? existingCodeSnap.get('createdAt') : FieldValue.serverTimestamp();
          transaction.set(existingCodeRef, { uid, createdAt }, { merge: true });
          if (storeSnap.exists) transaction.set(storeRef, { referralCode: existingCode }, { merge: true });
          return existingCode;
        }
      }
      const codeRef = db.doc(`referralCodes/${candidate}`);
      const codeSnap = await transaction.get(codeRef);
      if (codeSnap.exists && codeSnap.get('uid') !== uid) return null;
      const createdAt = codeSnap.exists ? codeSnap.get('createdAt') : FieldValue.serverTimestamp();
      transaction.set(codeRef, { uid, createdAt }, { merge: true });
      transaction.set(userRef, { referralCode: candidate, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      if (storeSnap.exists) transaction.set(storeRef, { referralCode: candidate }, { merge: true });
      return candidate;
    });
    if (result) return result;
  }
  throw Object.assign(new Error('A unique referral code could not be assigned. Retry shortly.'), { statusCode: 503 });
}

async function recordReferral(uid, rawCode) {
  const submittedCode = String(rawCode || '').trim();
  const referralCode = normalizeCode(submittedCode);
  const legacyMatch = submittedCode.match(/^MEDI-([A-Za-z0-9_-]{20,128})$/i);
  if (!validCode(referralCode) && !legacyMatch) throw Object.assign(new Error('Enter a valid referral code.'), { statusCode: 400 });
  const userRef = db.doc(`users/${uid}`);
  const codeRef = validCode(referralCode) ? db.doc(`referralCodes/${referralCode}`) : null;
  const buyer = await userRef.get();
  if (!buyer.exists || !buyer.get('storeId')) throw Object.assign(new Error('Create your store before applying a referral code.'), { statusCode: 409 });
  const referrerUid = codeRef ? String((await codeRef.get()).get('uid') || '') : legacyMatch?.[1] || '';
  if (!referrerUid || referrerUid === uid) return { recorded: false, reason: 'self-or-invalid' };

  const referralRef = db.doc(`referrals/${referrerUid}__${uid}`);
  const statsRef = db.doc(`referralStats/${referrerUid}`);
  const storeId = String(buyer.get('storeId'));
  const buyerStoreRef = db.doc(`stores/${storeId}`);
  const referrerRef = db.doc(`users/${referrerUid}`);
  await db.runTransaction(async (transaction) => {
    const [buyerSnap, buyerStoreSnap, referrerSnap, codeSnap, referralSnap] = await Promise.all([
      transaction.get(userRef), transaction.get(buyerStoreRef), transaction.get(referrerRef),
      codeRef ? transaction.get(codeRef) : Promise.resolve(null), transaction.get(referralRef),
    ]);
    if (!buyerSnap.exists || !buyerStoreSnap.exists || buyerStoreSnap.get('ownerUid') !== uid) {
      throw Object.assign(new Error('Referral attribution requires your own active store.'), { statusCode: 403 });
    }
    if ((codeRef && (!codeSnap?.exists || codeSnap.get('uid') !== referrerUid)) || !referrerSnap.exists || !referrerSnap.get('storeId')) {
      throw Object.assign(new Error('That referral code is not active.'), { statusCode: 400 });
    }
    const referrerStoreRef = db.doc(`stores/${referrerSnap.get('storeId')}`);
    const referrerMemberRef = db.doc(`stores/${referrerSnap.get('storeId')}/members/${referrerUid}`);
    const [referrerStoreSnap, referrerMemberSnap] = await Promise.all([
      transaction.get(referrerStoreRef), transaction.get(referrerMemberRef),
    ]);
    if (!referrerStoreSnap.exists || referrerStoreSnap.get('ownerUid') !== referrerUid
      || !referrerMemberSnap.exists || referrerMemberSnap.get('role') !== 'owner' || referrerMemberSnap.get('status') !== 'active') {
      throw Object.assign(new Error('That referral code is not active.'), { statusCode: 400 });
    }
    const referredBy = String(buyerSnap.get('referredBy') || '');
    if (referredBy && referredBy !== referrerUid) {
      throw Object.assign(new Error('A different referral is already linked to this account.'), { statusCode: 409 });
    }
    if (referralSnap.exists) return;
    if (buyerSnap.get('hasPaidSubscription') || buyerSnap.get('razorpayPaymentId')) {
      throw Object.assign(new Error('A referral can only be linked before the first paid subscription.'), { statusCode: 409 });
    }
    const buyerProfile = buyerSnap.data();
    const buyerStore = buyerStoreSnap.data();
    const email = String(buyerProfile.email || '').trim().toLowerCase();
    const name = String(buyerProfile.displayName || buyerProfile.name || email.split('@')[0] || 'Store owner').trim();
    const referralStoreName = String(buyerStore.name || buyerProfile.storeName || 'My Store').trim();
    transaction.set(userRef, { referredBy: referrerUid, referredByCode: submittedCode, referralLinkedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(referralRef, {
      referrerUid,
      referrerCode: submittedCode,
      referredUid: uid,
      referredUserId: uid,
      referredName: name,
      referredEmail: email,
      referredStoreName: referralStoreName,
      referredStoreId: storeId,
      status: 'joined',
      pointsAwarded: 1,
      rewardEligible: false,
      createdAt: FieldValue.serverTimestamp(),
      linkedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(statsRef, { joinedCount: FieldValue.increment(1), joinedPoints: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { recorded: true };
}

async function createOwnStore(uid, requestBody) {
  const userRef = db.doc(`users/${uid}`);
  const storeRef = db.doc(`stores/${uid}`);
  const memberRef = db.doc(`stores/${uid}/members/${uid}`);
  const settingsRef = db.doc(`stores/${uid}/settings/general`);
  const now = Date.now();
  const createdAt = Timestamp.fromMillis(now);
  const expiresAt = Timestamp.fromMillis(now + 7 * 86400000);
  const storeName = String(requestBody.storeName || '').trim().slice(0, 120) || 'My Store';
  const storeType = requestBody.storeType === 'retail' ? 'retail' : 'pharmacy';
  await db.runTransaction(async (transaction) => {
    const [userSnap, storeSnap, memberSnap] = await Promise.all([
      transaction.get(userRef), transaction.get(storeRef), transaction.get(memberRef),
    ]);
    if (storeSnap.exists && storeSnap.get('ownerUid') !== uid) {
      throw Object.assign(new Error('A store with this account ID already exists and cannot be replaced.'), { statusCode: 409 });
    }
    if (memberSnap.exists && memberSnap.get('status') === 'active' && memberSnap.get('role') !== 'owner') {
      throw Object.assign(new Error('This account already has an active store membership.'), { statusCode: 409 });
    }
    if (userSnap.exists && userSnap.get('storeId') === uid && memberSnap.exists && memberSnap.get('status') === 'active' && memberSnap.get('role') === 'owner') return;
    if (storeSnap.exists) throw Object.assign(new Error('Your existing store cannot be replaced. Contact support to restore access.'), { statusCode: 409 });
    const profile = {
      email: String(userSnap.exists ? userSnap.get('email') || '' : '').trim().toLowerCase(),
      storeId: uid,
      role: 'owner',
      storeName,
      storeType,
      status: 'Active',
      plan: '7 Days Free Trial',
      planName: '7 Days Free Trial',
      planType: 'trial',
      durationDays: 7,
      price: 0,
      createdAt,
      expiryDate: expiresAt,
      subscriptionEndsAt: expiresAt,
      migrationStatus: 'complete',
      updatedAt: FieldValue.serverTimestamp(),
    };
    transaction.set(userRef, profile, { merge: true });
    transaction.set(storeRef, {
      ownerUid: uid, name: storeName, storeType, status: 'Active', plan: '7 Days Free Trial', planName: '7 Days Free Trial',
      planType: 'trial', durationDays: 7, price: 0, createdAt, expiryDate: expiresAt, subscriptionEndsAt: expiresAt,
      migrationStatus: 'complete',
    }, { merge: true });
    transaction.set(memberRef, {
      uid, email: profile.email, role: 'owner', status: 'active', joinedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(settingsRef, { storeName, storeType, phone: '', address: '', gstin: '', dlNumber: '' }, { merge: true });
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
  await requireOwner(uid);
  const referralCode = await ensureReferralCode(uid);
  const referralQuery = db.collection('referrals').where('referrerUid', '==', uid);
  const [statsSnap, referralsSnap, countSnap] = await Promise.all([
    db.doc(`referralStats/${uid}`).get(),
    referralQuery.limit(100).get(),
    referralQuery.count().get(),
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
      status: data.status === 'verified' ? 'subscribed' : (data.status || 'joined'),
      pointsAwarded: Number(data.pointsAwarded || 0),
      createdAt: data.createdAt?.toMillis?.() || data.linkedAt?.toMillis?.() || data.verifiedAt?.toMillis?.() || null,
    };
  }));
  const stats = statsSnap.exists ? statsSnap.data() : {};
  const joinedPoints = Number(stats.joinedPoints || referrals.reduce((total, referral) => total + referral.pointsAwarded, 0));
  return respondPayload({
    referralCode,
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
    if (action !== 'attribute') return respond(res, 400, { error: 'Choose a valid referral action.' });
    return respond(res, 200, await recordReferral(uid, req.body?.referralCode));
  } catch (error) {
    return handleError(res, error);
  }
}
