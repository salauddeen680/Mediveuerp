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
      const sendWelcome = store.welcomeEmailSent !== true && !(Number(store.welcomeEmailClaimUntil) > now);
      const sendAlert = store.adminSignupAlertSent !== true && !(Number(store.adminSignupAlertClaimUntil) > now);
      if (sendWelcome) transaction.set(storeRef, { welcomeEmailClaimUntil: now + 5 * 60 * 1000 }, { merge: true });
      if (sendAlert) transaction.set(storeRef, { adminSignupAlertClaimUntil: now + 5 * 60 * 1000 }, { merge: true });
      return { sendWelcome, sendAlert };
    });
    if (!claimed.sendWelcome && !claimed.sendAlert) return respond(res, 200, { success: true, sent: false, reason: 'already-sent-or-in-progress' });

    try {
      const user = userSnap.data() || {};
      const storeSnapshot = await storeRef.get();
      const store = storeSnapshot.data() || {};
      const recipient = String(user.email || store.email || '').trim();
      if (shouldSkipRecipient(recipient)) {
        await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete(), adminSignupAlertClaimUntil: FieldValue.delete() }, { merge: true });
        return respond(res, 200, { success: true, sent: false, reason: 'recipient-skipped' });
      }

      let sent = false;
      if (claimed.sendWelcome) {
        const welcomeResult = await welcomeEmail(recipient, store, user);
        if (welcomeResult?.skipped) {
          await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true });
        } else {
          await storeRef.set({ welcomeEmailSent: true, welcomeEmailSentAt: FieldValue.serverTimestamp(), welcomeEmailClaimUntil: FieldValue.delete() }, { merge: true });
          const verified = await storeRef.get();
          if (verified.get('welcomeEmailSent') !== true) throw new Error('Welcome email sent flag could not be verified.');
          sent = true;
        }
      }
      if (claimed.sendAlert) {
        try {
          const alertResult = await adminSignupAlertEmail(process.env.GMAIL_USER, store, recipient);
          if (!alertResult?.skipped) {
            await storeRef.set({ adminSignupAlertSent: true, adminSignupAlertSentAt: FieldValue.serverTimestamp(), adminSignupAlertClaimUntil: FieldValue.delete() }, { merge: true });
            const verified = await storeRef.get();
            if (verified.get('adminSignupAlertSent') !== true) throw new Error('Admin signup alert sent flag could not be verified.');
            sent = true;
          } else {
            await storeRef.set({ adminSignupAlertClaimUntil: FieldValue.delete() }, { merge: true });
          }
        } catch (alertError) {
          await storeRef.set({ adminSignupAlertClaimUntil: FieldValue.delete() }, { merge: true }).catch(() => {});
          console.error('Admin signup alert email failed.', { storeId, code: alertError?.code || 'email-error' });
        }
      }
      return respond(res, 200, { success: true, sent });
    } catch (error) {
      await storeRef.set({ welcomeEmailClaimUntil: FieldValue.delete(), adminSignupAlertClaimUntil: FieldValue.delete() }, { merge: true }).catch(() => {});
      throw error;
    }
  } catch (error) {
    return handleError(res, error);
  }
}
