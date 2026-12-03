import { authenticate, handleCors, handleError, method, plans, razorpay, requireOwner, respond } from '../server/billing.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    const planId = String(req.body?.planId || '');
    const plan = plans[planId];
    if (!plan) return respond(res, 400, { error: 'Choose a valid subscription plan.' });
    const { userSnap } = await requireOwner(uid);
    const userData = userSnap.data();
    const submittedCode = String(req.body?.referralCode || '').trim().toUpperCase();
    const appliedCode = String(userData.referredByCode || '').trim().toUpperCase();
    if (submittedCode && submittedCode !== appliedCode) {
      return respond(res, 409, { error: 'Apply your referral code before starting checkout.' });
    }
    const referrerUid = String(userData.referredBy || '');
    if (referrerUid && (!/^[A-Za-z0-9_-]{20,128}$/.test(referrerUid) || referrerUid === uid)) {
      return respond(res, 400, { error: 'The linked referral is not valid for this account.' });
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
