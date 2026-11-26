import { authenticate, handleCors, handleError, method, requireOwner, respond } from '../../server/billing.js';
import { sendPlanActivatedForStore } from '../../server/email-events.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    const { storeId: ownStoreId } = await requireOwner(uid);
    const requestedStoreId = String(req.body?.storeId || ownStoreId);
    if (requestedStoreId !== ownStoreId) return respond(res, 403, { error: 'You can only send plan updates for your own store.' });
    const result = await sendPlanActivatedForStore(ownStoreId);
    return respond(res, 200, { success: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
}
