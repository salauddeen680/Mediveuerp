import { authenticate, crypto, db, FieldValue, handleCors, handleError, method, plans, razorpay, requireOwner, respond, safeEqualHex, Timestamp } from '../server/billing.js';
import { sendPlanActivatedForStore } from '../server/email-events.js';
import { entitlementExtensionStart, hasActiveEntitlement, paymentRecoveryEnd } from '../src/lib/entitlement.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    const { storeId } = await requireOwner(uid);
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
    if (![orderId, paymentId, signature].every((value) => typeof value === 'string' && value.length > 0)) {
      return respond(res, 400, { error: 'Payment confirmation details are incomplete.' });
    }

    const { client, keySecret } = razorpay();
    const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
    if (!safeEqualHex(signature, expected)) return respond(res, 400, { error: 'The payment signature could not be verified.' });

    const [order, initialPayment] = await Promise.all([client.orders.fetch(orderId), client.payments.fetch(paymentId)]);
    let payment = initialPayment;
    if (payment.status === 'authorized') payment = await client.payments.capture(paymentId, payment.amount, payment.currency);
    const planId = String(order.notes?.planId || '');
    const plan = plans[planId];
    const referrerUid = String(order.notes?.referrerUid || '');
    if (!plan || order.notes?.userId !== uid || order.amount !== plan.amount || order.currency !== 'INR'
      || order.status !== 'paid' || payment.order_id !== orderId || payment.amount !== plan.amount
      || payment.currency !== 'INR' || payment.status !== 'captured'
      || (referrerUid && (!/^[A-Za-z0-9_-]{20,128}$/.test(referrerUid) || referrerUid === uid))) {
      return respond(res, 400, { error: 'The captured payment does not match this account and subscription plan.' });
    }

    const userRef = db.doc(`users/${uid}`);
    const storeRef = db.doc(`stores/${storeId}`);
    const memberRef = db.doc(`stores/${storeId}/members/${uid}`);
    const paymentRef = db.doc(`users/${uid}/payments/${orderId}`);
    const entitlementRef = db.doc(`storeEntitlements/${storeId}`);
    const referralRef = referrerUid ? db.doc(`referrals/${referrerUid}__${uid}`) : null;
    const referrerRef = referralRef ? db.doc(`users/${referrerUid}`) : null;
    const statsRef = referralRef ? db.doc(`referralStats/${referrerUid}`) : null;
    const now = Date.now();

    const result = await db.runTransaction(async (transaction) => {
      const [paymentSnap, buyerSnap, buyerStoreSnap, buyerMemberSnap, referralSnap, referrerSnap, statsSnap, entitlementSnap] = await Promise.all([
        transaction.get(paymentRef), transaction.get(userRef), transaction.get(storeRef), transaction.get(memberRef),
        referralRef ? transaction.get(referralRef) : Promise.resolve(null),
        referrerRef ? transaction.get(referrerRef) : Promise.resolve(null),
        statsRef ? transaction.get(statsRef) : Promise.resolve(null), transaction.get(entitlementRef),
      ]);
      if (!buyerSnap.exists) throw Object.assign(new Error('Store account not found.'), { statusCode: 404 });
      if (!buyerStoreSnap.exists || buyerStoreSnap.get('ownerUid') !== uid
        || !buyerMemberSnap.exists || buyerMemberSnap.get('role') !== 'owner' || buyerMemberSnap.get('status') !== 'active') {
        throw Object.assign(new Error('Only the active store owner can activate a subscription.'), { statusCode: 403 });
      }
      const buyer = buyerSnap.data();
      if (paymentSnap.exists) {
        const existingEntitlement = entitlementSnap.data();
        const capturedAt = Number(payment.created_at) * 1000;
        const recoveredEnd = paymentRecoveryEnd(payment.created_at, plan.days, now);
        if (!hasActiveEntitlement(existingEntitlement, now) && recoveredEnd) {
          transaction.set(entitlementRef, { ownerUid: uid, source: 'payment', status: 'active', plan: plan.name,
            startedAt: Timestamp.fromMillis(capturedAt), expiresAt: Timestamp.fromMillis(recoveredEnd), lifetime: false, orderId, paymentId, updatedAt: FieldValue.serverTimestamp() });
          return { alreadyProcessed: true, restored: true, referralRewardDays: 0 };
        }
        return { alreadyProcessed: true, verificationRequired: !hasActiveEntitlement(existingEntitlement, now), referralRewardDays: 0 };
      }
      let referrerStoreSnap = null;
      let referrerMemberSnap = null;
      let referrerEntitlementSnap = null;
      if (referralRef && referrerSnap?.exists && referrerSnap.get('storeId')) {
        const referrerStoreId = String(referrerSnap.get('storeId'));
        [referrerStoreSnap, referrerMemberSnap, referrerEntitlementSnap] = await Promise.all([
          transaction.get(db.doc(`stores/${referrerStoreId}`)),
          transaction.get(db.doc(`stores/${referrerStoreId}/members/${referrerUid}`)),
          transaction.get(db.doc(`storeEntitlements/${referrerStoreId}`)),
        ]);
      }
      const previousEntitlement = entitlementSnap.data();
      const previousEnd = entitlementExtensionStart(previousEntitlement, now);
      const subscriptionEndsAt = Math.max(now, previousEnd) + plan.days * 86400000;
      const expiryDate = Timestamp.fromMillis(subscriptionEndsAt);
      transaction.set(paymentRef, { razorpayPaymentId: paymentId, planId, amount: plan.amount, status: 'captured', verifiedAt: FieldValue.serverTimestamp() });
      if (!(hasActiveEntitlement(previousEntitlement, now) && previousEntitlement.source === 'admin' && previousEntitlement.lifetime === true)) {
        transaction.set(entitlementRef, { ownerUid: uid, source: 'payment', status: 'active', plan: plan.name,
          startedAt: Timestamp.fromMillis(now), expiresAt: expiryDate, lifetime: false, orderId, paymentId, updatedAt: FieldValue.serverTimestamp() });
      }
      const profile = {
        plan: plan.name,
        planName: plan.name,
        planType: planId,
        durationDays: plan.days,
        price: plan.amount / 100,
        status: buyerStoreSnap.get('status') === 'Suspended' ? 'Suspended' : 'Active',
        createdAt: previousEnd > now ? buyer.createdAt : now,
        expiryDate,
        subscriptionEndsAt: expiryDate,
        hasPaidSubscription: true,
        razorpayPaymentId: paymentId,
        updatedAt: FieldValue.serverTimestamp(),
      };
      transaction.set(userRef, profile, { merge: true });
      transaction.set(storeRef, profile, { merge: true });

      let referralRewardDays = 0;
      const canVerifyReferral = referralRef && referrerSnap?.exists
        && buyer.referredBy === referrerUid
        && referralSnap?.exists
        && referralSnap.get('referrerUid') === referrerUid
        && referralSnap.get('referredUserId') === uid
        && ['joined', 'pending'].includes(referralSnap.get('status'))
        && referrerStoreSnap?.exists
        && referrerStoreSnap.get('ownerUid') === referrerUid
        && referrerMemberSnap?.exists
        && referrerMemberSnap.get('role') === 'owner'
        && referrerMemberSnap.get('status') === 'active';
      if (canVerifyReferral) {
        const qualifiedCount = Number(statsSnap?.get('qualifiedPurchases') ?? statsSnap?.get('qualifiedMonthly') ?? 0) + 1;
        const earnedMonths = Math.floor(qualifiedCount / 3);
        const appliedMonths = Number(statsSnap?.get('rewardMonthsApplied') || 0);
        const monthsToApply = Math.max(0, earnedMonths - appliedMonths);
        transaction.set(userRef, { referredBy: referrerUid, referralLinkedAt: buyer.referralLinkedAt || FieldValue.serverTimestamp() }, { merge: true });
        transaction.set(referralRef, {
          referrerUid, referredUid: uid, referredUserId: uid, status: 'subscribed', rewardEligible: true,
          pointsAwarded: referralSnap.get('pointsAwarded') || 1,
          qualifyingOrderId: orderId, qualifyingPaymentId: paymentId, verifiedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(statsRef, {
          qualifiedPurchases: qualifiedCount,
          rewardMonthsEarned: earnedMonths,
          rewardMonthsApplied: appliedMonths + monthsToApply,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        if (monthsToApply > 0) {
          const referrer = referrerSnap.data();
          const referrerEntitlement = referrerEntitlementSnap?.data();
          const referrerPlanDays = /year|2799/i.test(referrer.plan || '') ? 365 : /month|249/i.test(referrer.plan || '') ? 30 : 0;
          const currentEnd = entitlementExtensionStart(referrerEntitlement, now);
          const rewardStart = Math.max(now, currentEnd);
          referralRewardDays = monthsToApply * 30;
          const keepsExistingPlan = Boolean(referrer.plan && referrer.plan !== '7 Days Free Trial');
          const rewardPlan = keepsExistingPlan ? referrer.plan : plans.monthly.name;
          const rewardPlanType = keepsExistingPlan ? (referrer.planType || (/year|2799/i.test(rewardPlan) ? 'yearly' : /custom/i.test(rewardPlan) ? 'custom' : 'monthly')) : 'monthly';
          const rewardExpiry = Timestamp.fromMillis(rewardStart + referralRewardDays * 86400000);
          const rewardProfile = {
            plan: rewardPlan,
            planName: rewardPlan,
            planType: rewardPlanType,
            durationDays: keepsExistingPlan ? (Number(referrer.durationDays) || referrerPlanDays || 30) : 30,
            price: keepsExistingPlan ? (referrer.price ?? null) : 0,
            status: referrerStoreSnap.get('status') === 'Suspended' ? 'Suspended' : 'Active',
            createdAt: currentEnd > now ? referrer.createdAt : rewardStart,
            expiryDate: rewardExpiry,
            subscriptionEndsAt: rewardExpiry,
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (!(hasActiveEntitlement(referrerEntitlement, now) && referrerEntitlement.source === 'admin' && referrerEntitlement.lifetime === true)) {
            transaction.set(db.doc(`storeEntitlements/${referrer.storeId}`), { ownerUid: referrerUid, source: 'referral', status: 'active', plan: rewardPlan,
              startedAt: Timestamp.fromMillis(now), expiresAt: rewardExpiry, lifetime: false, qualifyingOrderId: orderId, updatedAt: FieldValue.serverTimestamp() });
          }
          transaction.set(referrerRef, rewardProfile, { merge: true });
          if (referrer.storeId) transaction.set(db.doc(`stores/${referrer.storeId}`), rewardProfile, { merge: true });
        }
      }
      return { alreadyProcessed: false, referralRewardDays };
    });
    if (!result.alreadyProcessed) {
      await sendPlanActivatedForStore(storeId).catch((error) => {
        console.error('Payment activation email failed.', { storeId, code: error?.code || 'email-error' });
      });
    }
    return respond(res, 200, { verified: !result.verificationRequired, ...result });
  } catch (error) {
    return handleError(res, error);
  }
}
