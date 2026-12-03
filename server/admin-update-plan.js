import { authenticateSuperAdmin, db, handleCors, handleError, method, respond } from './billing.js';
import { sendPlanActivatedForStore } from './email-events.js';

const standardPlans = new Set([
  '7 Days Free Trial',
  'Monthly Plan (₹249)',
  'Yearly Plan (₹2799)',
  'Lifetime Access',
]);

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    await authenticateSuperAdmin(req);
    const userId = String(req.body?.userId || '');
    const plan = String(req.body?.plan || '');
    const customDays = req.body?.customDays;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
      return respond(res, 400, { error: 'A valid store owner ID is required.' });
    }
    let finalPlan = plan;
    let planType = 'custom';
    let durationDays = 0;
    let price = null;
    if (plan === 'Custom Days') {
      if (!Number.isSafeInteger(customDays) || customDays < 1 || customDays > 36500) {
        return respond(res, 400, { error: 'Custom plan duration must be a whole number between 1 and 36,500 days.' });
      }
      finalPlan = `Custom Plan (${customDays} Days)`;
      durationDays = customDays;
    } else if (standardPlans.has(plan)) {
      if (/7 Days Free Trial/.test(plan)) {
        planType = 'trial';
        durationDays = 7;
        price = 0;
      } else if (/Monthly/.test(plan)) {
        planType = 'monthly';
        durationDays = 30;
        price = 249;
      } else if (/Yearly/.test(plan)) {
        planType = 'yearly';
        durationDays = 365;
        price = 2799;
      } else {
        planType = 'lifetime';
      }
    } else {
      return respond(res, 400, { error: 'Choose one of the available subscription plans.' });
    }

    const owner = await db.doc(`users/${userId}`).get();
    const storeId = String(owner.get('storeId') || userId);
    const store = await db.doc(`stores/${storeId}`).get();
    if (!owner.exists || !store.exists || store.get('ownerUid') !== userId) {
      return respond(res, 404, { error: 'The store owner could not be verified.' });
    }
    const startedAt = Date.now();
    const expiryDate = durationDays ? new Date(startedAt + durationDays * 86400000) : null;
    const update = {
      plan: finalPlan,
      planName: finalPlan,
      planType,
      durationDays,
      price,
      createdAt: startedAt,
      status: 'Active',
      expiryDate,
      subscriptionEndsAt: expiryDate,
    };
    const batch = db.batch();
    batch.set(db.doc(`users/${userId}`), update, { merge: true });
    batch.set(db.doc(`stores/${storeId}`), update, { merge: true });
    batch.set(db.doc(`storeEntitlements/${storeId}`), {
      ownerUid: userId, source: 'admin', status: 'active', plan: finalPlan,
      startedAt: new Date(startedAt), expiresAt: expiryDate, lifetime: planType === 'lifetime', updatedAt: new Date(),
    });
    await batch.commit();
    await sendPlanActivatedForStore(storeId).catch((error) => {
      console.error('Plan activation email failed.', { storeId, code: error?.code || 'email-error' });
    });
    return respond(res, 200, { success: true, plan: finalPlan });
  } catch (error) {
    return handleError(res, error);
  }
}
