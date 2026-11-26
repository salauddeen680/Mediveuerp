import { authenticateSuperAdmin, handleCors, handleError, method, respond } from '../../server/billing.js';
import { runExpiryReminders } from '../../server/expiry-reminders.js';
import { getEmailConfiguration, testEmail } from '../../server/mailer.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  try {
    await authenticateSuperAdmin(req);
    if (req.method === 'GET') return respond(res, 200, getEmailConfiguration());
    if (!method(req, res, 'POST')) return;

    const action = String(req.body?.action || '');
    if (action === 'send-test') {
      const { senderConfigured, appPasswordConfigured } = getEmailConfiguration();
      if (!senderConfigured || !appPasswordConfigured) return respond(res, 503, { error: 'Set GMAIL_USER and GMAIL_APP_PASSWORD in the project environment first.' });
      await testEmail(process.env.GMAIL_USER);
      return respond(res, 200, { success: true, message: 'Test email sent to the configured Gmail sender address.' });
    }
    if (action === 'run-expiry-check') {
      const counts = await runExpiryReminders();
      return respond(res, 200, { success: true, ...counts });
    }
    return respond(res, 400, { error: 'Choose a supported email action.' });
  } catch (error) {
    return handleError(res, error);
  }
}
