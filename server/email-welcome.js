import { authenticate, db, FieldValue, handleCors, handleError, method, requireOwner, respond } from './billing.js';
import { adminSignupAlertEmail, shouldSkipRecipient, welcomeEmail } from './mailer.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    const { userSnap, storeId } = await requireOwner(uid);
    const storeRef = db.doc(`stores/${storeId}`);
    const now = Date.now();
    const claimed = await db.runTransaction(async (transaction) => {
      const storeSnapshot = await transaction.get(storeRef);
      if (!storeSnapshot.exists) throw Object.assign(new Error('Your store profile is not ready.'), { statusCode: 409 });
      const store = storeSnapshot.data();
      if (store.welcomeEmailSent === true) return false;
      if (Number(store.welcomeEmailClaimUntil) > now) return false;
      transaction.set(storeRef, { welcomeEmailClaimUntil: now + 5 * 60 * 1000 }, { merge: true });
      return true;
    });
    if (!claimed) return respond(res, 200, { success: true, sent: false, reason: 'already-sent-or-in-progress' });

    try {
      const user = userSnap.data() || {};
      const storeSnapshot = await storeRef.get();
      const store = storeSnapshot.data() || {};
      const recipient = String(user.email || store.email || '').trim();
      if (shouldSkipRecipient(recipient)) {
        await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true });
        return respond(res, 200, { success: true, sent: false, reason: 'recipient-skipped' });
      }

      const welcomeResult = await welcomeEmail(recipient, store, user);
      if (welcomeResult?.skipped) {
        await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true });
        return respond(res, 200, { success: true, sent: false, reason: 'recipient-skipped' });
      }
      await storeRef.set({ welcomeEmailSent: true, welcomeEmailSentAt: FieldValue.serverTimestamp(), welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true });
      try {
        await adminSignupAlertEmail(process.env.GMAIL_USER, store, recipient);
      } catch (alertError) {
        console.error('Admin signup alert email failed.', { storeId, code: alertError?.code || 'email-error' });
      }
      return respond(res, 200, { success: true, sent: true });
    } catch (error) {
      await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true }).catch(() => {});
      throw error;
    }
  } catch (error) {
    return handleError(res, error);
  }
}
