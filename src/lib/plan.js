import { useEffect, useState } from 'react';
import { entitlementMillis, hasActiveEntitlement } from './entitlement';

const DAY = 24 * 60 * 60 * 1000;

export function getPlanDays(plan) {
  const s = String(plan || '').toLowerCase();
  if (s.includes('custom')) {
    const match = s.match(/(\d+)\s*days?/);
    return match ? Number(match[1]) : 7;
  }
  if (s.includes('lifetime') || s.includes('unlimited')) return 36500;
  if (s.includes('year') || s.includes('2799')) return 365;
  if (s.includes('month') || s.includes('249')) return 30;
  return 7;
}

export function getPlanInfo(data) {
  const entitlement = data?.entitlement;
  const plan = entitlement?.plan || 'Verification required';
  const status = hasActiveEntitlement(entitlement) && data?.status !== 'Suspended' ? 'Active' : 'Verification required';
  const startedAt = entitlementMillis(entitlement?.startedAt);
  const expiresAt = entitlement?.source === 'admin' && entitlement?.lifetime === true ? 8640000000000000 : entitlementMillis(entitlement?.expiresAt);
  return {
    plan,
    status,
    startedAt,
    expiresAt,
    expiryLabel: entitlement?.source === 'admin' && entitlement?.lifetime === true ? 'Lifetime' : expiresAt ? new Date(expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not verified',
  };
}

export function isPlanBlocked(data) {
  return data?.status === 'Suspended' || !hasActiveEntitlement(data?.entitlement);
}

export function useSubscriptionTimer(data, enabled = true, tickMs = 1000) {
  const info = getPlanInfo(data);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return undefined;
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [enabled, tickMs]);

  const diff = Math.max(0, info.expiresAt - now);
  const timeLeft = {
    days: Math.floor(diff / DAY),
    hours: Math.floor((diff / (60 * 60 * 1000)) % 24),
    minutes: Math.floor((diff / 60000) % 60),
    seconds: Math.floor((diff / 1000) % 60),
    isExpired: diff <= 0,
  };
  return { ...info, timeLeft, isUrgent: timeLeft.days <= 3 };
}
