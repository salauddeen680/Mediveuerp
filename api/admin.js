import { respond } from '../server/billing.js';
import operationsHandler from '../server/admin-operations.js';
import updateLimitHandler from '../server/admin-update-limit.js';
import updatePlanHandler from '../server/admin-update-plan.js';

function getAction(req) {
  const queryAction = req.query?.action || new URL(req.url, 'http://localhost').searchParams.get('action');
  if (queryAction) return String(queryAction);
  const bodyAction = String(req.body?.action || '');
  return ['store-profile', 'store-status', 'extend', 'broadcast'].includes(bodyAction) ? 'operations' : bodyAction;
}

export default async function handler(req, res) {
  const action = getAction(req);
  if (action === 'operations') return operationsHandler(req, res);
  if (action === 'update-limit') return updateLimitHandler(req, res);
  if (action === 'update-plan') return updatePlanHandler(req, res);
  return respond(res, 400, { error: 'Choose a supported admin action.' });
}
