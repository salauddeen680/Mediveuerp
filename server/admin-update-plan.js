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
    batch.set(db.doc(`stores/${userId}`), update, { merge: true });
    await batch.commit();
    await sendPlanActivatedForStore(userId).catch((error) => {
      console.error('Plan activation email failed.', { storeId: userId, code: error?.code || 'email-error' });
    });
    return respond(res, 200, { success: true, plan: finalPlan });
  } catch (error) {
    return handleError(res, error);
  }
}
