import { respond } from '../server/billing.js';
import emailToolsHandler from '../server/email-admin-tools.js';
import cronHandler from '../server/email-cron.js';
import planActivatedHandler from '../server/email-plan-activated.js';
import welcomeHandler from '../server/email-welcome.js';

function getAction(req) {
  const queryAction = req.query?.action || new URL(req.url, 'http://localhost').searchParams.get('action');
  return String(queryAction || req.body?.action || '');
}

export default async function handler(req, res) {
  const action = getAction(req);
  if (action === 'welcome') return welcomeHandler(req, res);
  if (action === 'plan-activated') return planActivatedHandler(req, res);
  if (action === 'status' || action === 'email-tools') return emailToolsHandler(req, res);
  if (action === 'test' || action === 'send-test' || action === 'run-expiry-check') {
    req.body = { ...(req.body || {}), action: action === 'test' ? 'send-test' : action };
    return emailToolsHandler(req, res);
  }
  if (action === 'expiry-reminders') return cronHandler(req, res);
  return respond(res, 400, { error: 'Choose a supported email action.' });
}
