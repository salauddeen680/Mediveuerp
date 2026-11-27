import { authenticateSuperAdmin, db, handleCors, handleError, method, respond } from './billing.js';
import { sendPlanActivatedForStore } from './email-events.js';

const validId = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(String(value || ''));
const cleanText = (value, max) => String(value || '').trim().slice(0, max);

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    await authenticateSuperAdmin(req);
    const action = String(req.body?.action || '');
    if (action === 'store-profile' || action === 'store-status' || action === 'extend') {
      const storeId = String(req.body?.storeId || '');
      if (!validId(storeId)) return respond(res, 400, { error: 'A valid store ID is required.' });
      const storeRef = db.doc(`stores/${storeId}`);
      const userRef = db.doc(`users/${storeId}`);
      const storeSnap = await storeRef.get();
      const userSnap = await userRef.get();
      const userData = userSnap.data() || {};
      const ownerUid = String(storeSnap.get('ownerUid') || userData.uid || storeId);
      const ownerRef = db.doc(`users/${ownerUid}`);
      const batch = db.batch();
      if (action === 'store-profile') {
        const name = cleanText(req.body?.name, 120);
        const phone = cleanText(req.body?.phone, 24);
        const notes = cleanText(req.body?.notes, 2000);
        if (!name) return respond(res, 400, { error: 'Store name cannot be empty.' });
        batch.set(storeRef, { name, phone, adminNotes: notes, adminUpdatedAt: new Date() }, { merge: true });
        batch.set(ownerRef, { storeName: name, phone }, { merge: true });
      } else if (action === 'store-status') {
        const status = req.body?.status === 'Suspended' ? 'Suspended' : 'Active';
        batch.set(storeRef, { status }, { merge: true });
        batch.set(ownerRef, { status }, { merge: true });
      } else {
        const currentExpiry = storeSnap.get('subscriptionEndsAt')?.toMillis?.() || Number(storeSnap.get('subscriptionEndsAt')) || Date.now();
        const nextExpiry = new Date(Math.max(currentExpiry, Date.now()) + 7 * 86400000);
        batch.set(storeRef, { subscriptionEndsAt: nextExpiry, expiryDate: nextExpiry, status: 'Active' }, { merge: true });
        batch.set(ownerRef, { subscriptionEndsAt: nextExpiry, expiryDate: nextExpiry, status: 'Active' }, { merge: true });
      }
      await batch.commit();
      if (action === 'extend') {
        await sendPlanActivatedForStore(storeId).catch((error) => {
          console.error('Plan extension email failed.', { storeId, code: error?.code || 'email-error' });
        });
      }
      return respond(res, 200, { success: true });
    }
    if (action === 'broadcast') {
      const title = cleanText(req.body?.title, 100);
      const message = cleanText(req.body?.message, 500);
      const type = ['info', 'offer', 'update'].includes(req.body?.type) ? req.body.type : 'info';
      await db.doc('admin/broadcast').set({ enabled: Boolean(req.body?.enabled) && Boolean(title && message), title, message, type, updatedAt: new Date() }, { merge: true });
      return respond(res, 200, { success: true });
    }
    return respond(res, 400, { error: 'Choose a supported admin operation.' });
  } catch (error) {
    return handleError(res, error);
  }
}
