import { timingSafeEqual } from 'node:crypto';
import { handleCors, method, respond } from '../../server/billing.js';
import { runExpiryReminders } from '../../server/expiry-reminders.js';

function validCronAuthorization(header) {
  const secret = process.env.CRON_SECRET;
  const supplied = String(header || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!secret || !supplied) return false;
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'GET')) return;
  if (!validCronAuthorization(req.headers.authorization)) return respond(res, 401, { error: 'Unauthorized cron request.' });
  try {
    const counts = await runExpiryReminders();
    return respond(res, 200, { success: true, ...counts });
  } catch (error) {
    console.error('Expiry reminder cron failed.', { code: error?.code || 'cron-error' });
    return respond(res, 500, { error: 'The expiry reminder check could not be completed.' });
  }
}
