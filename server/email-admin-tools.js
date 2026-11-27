import { authenticateSuperAdmin, handleCors, handleError, method, respond } from './billing.js';
import { runExpiryReminders } from './expiry-reminders.js';
import { getEmailConfiguration, testEmail } from './mailer.js';

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  try {
    await authenticateSuperAdmin(req);
    if (req.method === 'GET') return respond(res, 200, getEmailConfiguration());
    if (!method(req, res, 'POST')) return;

    const action = String(req.body?.action || '');
    if (action === 'send-test') {
      const configuration = getEmailConfiguration();
      if (!configuration.senderConfigured) return respond(res, 503, { error: 'Configure Resend or Gmail SMTP in the project environment first.' });
      const recipient = String(process.env.EMAIL_TEST_RECIPIENT || process.env.GMAIL_USER || configuration.supportEmail || '').trim();
      const result = await testEmail(recipient);
      if (result?.skipped) return respond(res, 200, { success: true, sent: false, reason: 'recipient-skipped', message: 'Test email skipped because the configured recipient is invalid or excluded.' });
      return respond(res, 200, { success: true, sent: true, message: 'Test email sent through the active provider.' });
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
