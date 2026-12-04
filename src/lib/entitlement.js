export const DAY_MS = 86400000;
const SOURCES = new Set(['trial', 'payment', 'referral', 'admin']);

export function entitlementMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  return 0;
}

export function hasActiveEntitlement(entitlement, now = Date.now()) {
  if (!entitlement || entitlement.status !== 'active' || !SOURCES.has(entitlement.source)) return false;
  if (entitlement.source === 'admin' && entitlement.lifetime === true) return true;
  return entitlementMillis(entitlement.expiresAt) > now;
}

export function resolveStoreEntitlement(entitlement, store, owner, ownerUid, now = Date.now()) {
  if (entitlement) return entitlement;
  for (const data of [store, owner]) {
    if (!data || ['Suspended', 'Expired'].includes(data.status)) continue;
    const startedAt = entitlementMillis(data.createdAt);
    const trialEnd = (data.planType === 'trial' || data.plan === '7 Days Free Trial') && typeof data.createdAt?.toMillis === 'function' && startedAt ? startedAt + 7 * DAY_MS : 0;
    const expiresAt = Math.max(trialEnd, entitlementMillis(data.expiryDate), entitlementMillis(data.subscriptionEndsAt));
    if (data.lifetime === true || expiresAt > now) {
      return { ownerUid, status: 'active', source: data.lifetime === true ? 'admin' : 'trial', lifetime: data.lifetime === true, plan: data.planName || data.plan || 'Active plan', startedAt, expiresAt };
    }
  }
  return null;
}

export function trialEndForAccount(creationTime, now = Date.now()) {
  const startedAt = Date.parse(creationTime);
  return Number.isFinite(startedAt) && startedAt <= now && startedAt + 7 * DAY_MS > now ? startedAt + 7 * DAY_MS : 0;
}

export function paymentRecoveryEnd(createdAtSeconds, days, now = Date.now()) {
  const capturedAt = Number(createdAtSeconds) * 1000;
  const expiresAt = capturedAt + days * DAY_MS;
  return Number.isFinite(capturedAt) && capturedAt > 0 && capturedAt <= now && expiresAt > now ? expiresAt : 0;
}

export function entitlementExtensionStart(entitlement, now = Date.now()) {
  if (!hasActiveEntitlement(entitlement, now) || entitlement.lifetime === true) return now;
  return Math.max(now, entitlementMillis(entitlement.expiresAt));
}
