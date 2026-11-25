import { authenticateSuperAdmin, db, handleCors, handleError, method, respond } from '../../server/billing.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    await authenticateSuperAdmin(req);
    const userLimit = req.body?.userLimit;
    if (!Number.isSafeInteger(userLimit) || userLimit < 1 || userLimit > 1000000) {
      return respond(res, 400, { error: 'Enter a whole-number user limit between 1 and 1,000,000.' });
    }
    await db.doc('admin/config').set({ userLimit }, { merge: true });
    return respond(res, 200, { success: true });
  } catch (error) {
    return handleError(res, error);
  }
}
