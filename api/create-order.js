import { authenticate, db, FieldValue, handleCors, handleError, method, plans, razorpay, requireOwner, respond } from '../server/billing.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    const planId = String(req.body?.planId || '');
    const plan = plans[planId];
    if (!plan) return respond(res, 400, { error: 'Choose a valid subscription plan.' });
    const { userSnap, storeId } = await requireOwner(uid);
    const userData = userSnap.data();
    const submittedReferralCode = String(req.body?.referralCode || '').trim();
    let referrerUid = String(userData.referredBy || '');
    if (submittedReferralCode) {
      let matchedUid = '';
      const cleanCode = submittedReferralCode.toUpperCase().match(/^MED-[A-Z0-9]{8}$/);
      if (cleanCode) matchedUid = String((await db.doc(`referralCodes/${cleanCode[0]}`).get()).get('uid') || '');
      const legacyCode = submittedReferralCode.match(/^MEDI-([A-Za-z0-9_-]{20,128})$/i);
      if (!matchedUid && legacyCode) matchedUid = legacyCode[1];
      if (!matchedUid) return respond(res, 400, { error: 'That owner referral code is invalid or inactive.' });
      if (referrerUid && referrerUid !== matchedUid) {
        return respond(res, 409, { error: 'A different owner referral is already linked to this account.' });
      }
      referrerUid = matchedUid;
    }

    if (referrerUid) {
      if (!/^[A-Za-z0-9_-]{20,128}$/.test(referrerUid) || referrerUid === uid) {
        return respond(res, 400, { error: 'That owner referral code is not valid for this account.' });
      }
      const buyerRef = db.doc(`users/${uid}`);
      const buyerStoreRef = db.doc(`stores/${storeId}`);
      const buyerMemberRef = db.doc(`stores/${storeId}/members/${uid}`);
      const referrerRef = db.doc(`users/${referrerUid}`);
      const referralRef = db.doc(`referrals/${referrerUid}__${uid}`);
      await db.runTransaction(async (transaction) => {
        const [buyerSnap, buyerStoreSnap, buyerMemberSnap, referrerSnap, referralSnap] = await Promise.all([
          transaction.get(buyerRef), transaction.get(buyerStoreRef), transaction.get(buyerMemberRef),
          transaction.get(referrerRef), transaction.get(referralRef),
        ]);
        if (!buyerSnap.exists || !buyerStoreSnap.exists || buyerStoreSnap.get('ownerUid') !== uid
          || !buyerMemberSnap.exists || buyerMemberSnap.get('role') !== 'owner' || buyerMemberSnap.get('status') !== 'active') {
          throw Object.assign(new Error('Only an active store owner can link an owner referral.'), { statusCode: 403 });
        }
        const buyer = buyerSnap.data();
        if (buyer.referredBy && buyer.referredBy !== referrerUid) {
          throw Object.assign(new Error('A different owner referral is already linked to this account.'), { statusCode: 409 });
        }
        if (!referrerSnap.exists || !referrerSnap.get('storeId')) {
          throw Object.assign(new Error('That owner referral code is not active.'), { statusCode: 400 });
        }
        const referrerStoreId = String(referrerSnap.get('storeId'));
        const [referrerStoreSnap, referrerMemberSnap] = await Promise.all([
          transaction.get(db.doc(`stores/${referrerStoreId}`)),
          transaction.get(db.doc(`stores/${referrerStoreId}/members/${referrerUid}`)),
        ]);
        if (!referrerStoreSnap.exists || referrerStoreSnap.get('ownerUid') !== referrerUid
          || !referrerMemberSnap.exists || referrerMemberSnap.get('role') !== 'owner' || referrerMemberSnap.get('status') !== 'active') {
          throw Object.assign(new Error('That owner referral code is not active.'), { statusCode: 400 });
        }
        if (!buyer.referredBy && (buyer.hasPaidSubscription || buyer.razorpayPaymentId)) {
          throw Object.assign(new Error('An owner referral can only be linked before the first paid subscription.'), { statusCode: 409 });
        }
        if (!referralSnap.exists) {
          const buyerEmail = String(buyer.email || '').trim().toLowerCase();
          const buyerStoreName = String(buyerStoreSnap.get('name') || buyer.storeName || 'My Store');
          const referralCode = submittedReferralCode || String(buyer.referredByCode || '');
          transaction.set(buyerRef, { referredBy: referrerUid, referredByCode: referralCode, referralLinkedAt: FieldValue.serverTimestamp() }, { merge: true });
          transaction.set(referralRef, {
            referrerUid, referrerCode: referralCode, referredUid: uid, referredUserId: uid,
            referredName: String(buyer.displayName || buyer.name || buyerEmail.split('@')[0] || 'Store owner'),
            referredEmail: buyerEmail, referredStoreName: buyerStoreName, referredStoreId: storeId,
            status: 'joined', pointsAwarded: 1, linkedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp(), rewardEligible: false,
          });
          transaction.set(db.doc(`referralStats/${referrerUid}`), {
            joinedCount: FieldValue.increment(1), joinedPoints: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        } else if (referralSnap.get('referrerUid') !== referrerUid || referralSnap.get('referredUserId') !== uid) {
          throw Object.assign(new Error('This owner referral record could not be verified.'), { statusCode: 409 });
        }
      });
    }

    const { client, keyId } = razorpay();
    const order = await client.orders.create({
      amount: plan.amount,
      currency: 'INR',
      receipt: `mediveu_${uid.slice(0, 12)}_${Date.now()}`,
      notes: { userId: uid, planId, referrerUid },
    });
    return respond(res, 200, { id: order.id, amount: order.amount, currency: order.currency, keyId, planId });
  } catch (error) {
    return handleError(res, error);
  }
}
