import { authenticateSuperAdmin, db, handleCors, handleError, method, respond } from '../../server/billing.js';
import { sendPlanActivatedForStore } from '../../server/email-events.js';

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
    let durationDays = 0;
    if (plan === 'Custom Days') {
      if (!Number.isSafeInteger(customDays) || customDays < 1 || customDays > 36500) {
        return respond(res, 400, { error: 'Custom plan duration must be a whole number between 1 and 36,500 days.' });
      }
      finalPlan = `Custom Plan (${customDays} Days)`;
      durationDays = customDays;
    } else if (standardPlans.has(plan)) {
      if (/7 Days Free Trial/.test(plan)) durationDays = 7;
      else if (/Monthly/.test(plan)) durationDays = 30;
      else if (/Yearly/.test(plan)) durationDays = 365;
    } else {
      return respond(res, 400, { error: 'Choose one of the available subscription plans.' });
    }

    const startedAt = Date.now();
    const update = {
      plan: finalPlan,
      createdAt: startedAt,
      status: 'Active',
      subscriptionEndsAt: durationDays ? new Date(startedAt + durationDays * 86400000) : null,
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
