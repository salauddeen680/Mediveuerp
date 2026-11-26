import { authenticate, handleCors, handleError, method, recordStoreUsage, respond } from '../../server/billing.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    await recordStoreUsage(uid);
    return respond(res, 200, { success: true });
  } catch (error) {
    return handleError(res, error);
  }
}
