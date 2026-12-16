import crypto from 'node:crypto';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import Razorpay from 'razorpay';
import { hasActiveEntitlement } from '../src/lib/entitlement.js';

export const plans = {
  monthly: { name: 'Monthly Plan (₹249)', amount: 24900, days: 30 },
  yearly: { name: 'Yearly Plan (₹2799)', amount: 279900, days: 365 },
};

function serviceAccount() {
  const value = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error('Missing service-account fields.');
    return { ...parsed, private_key: parsed.private_key.replace(/\\n/g, '\n') };
  } catch {
    throw Object.assign(new Error('Firebase server credentials are not configured correctly.'), { statusCode: 500 });
  }
}

const firebaseApp = getApps()[0] || initializeApp({
  credential: serviceAccount() ? cert(serviceAccount()) : applicationDefault(),
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'mediveuerp',
});
export const db = getFirestore(firebaseApp);

const DEFAULT_APP_URL = 'https://www.mediveu.site';

function originOf(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

// Adds the origin plus its apex/www counterpart so a domain change or www redirect never breaks CORS.
function addWithWwwVariants(set, value) {
  const origin = originOf(value);
  if (!origin) return;
  set.add(origin);
  const url = new URL(origin);
  if (url.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return;
  url.hostname = url.hostname.startsWith('www.') ? url.hostname.slice(4) : `www.${url.hostname}`;
  set.add(url.origin);
}

function buildAllowedOrigins() {
  const set = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);
  addWithWwwVariants(set, process.env.APP_BASE_URL || DEFAULT_APP_URL);
  addWithWwwVariants(set, process.env.VERCEL_PROJECT_PRODUCTION_URL);
  addWithWwwVariants(set, process.env.VERCEL_URL);
  String(process.env.ALLOWED_ORIGINS || '').split(',').forEach((entry) => addWithWwwVariants(set, entry));
  const production = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  if (!production) ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'].forEach((o) => set.add(o));
  return set;
}

const allowedOrigins = buildAllowedOrigins();

function isSameOrigin(req, origin) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function handleCors(req, res) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin) {
    if (!allowedOrigins.has(origin) && !isSameOrigin(req, origin)) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(403).json({ error: 'Request origin is not allowed.' });
      return true;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function respond(res, statusCode, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(statusCode).json(payload);
}

export function method(req, res, expected) {
  if (req.method !== expected) {
    res.setHeader('Allow', expected);
    respond(res, 405, { error: 'Method not allowed.' });
    return false;
  }
  return true;
}

export async function authenticate(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error('Sign in to continue.'), { statusCode: 401 });
  const decoded = await (await import('firebase-admin/auth')).getAuth(firebaseApp).verifyIdToken(token);
  return decoded.uid;
}

export async function recordStoreUsage(uid, field = 'active') {
  if (!['active', 'purchaseBillScans', 'labelScans'].includes(field)) return;
  const user = await db.doc(`users/${uid}`).get();
  const storeId = user.get('storeId') || uid;
  const update = { lastActiveAt: FieldValue.serverTimestamp() };
  if (field !== 'active') update[field] = FieldValue.increment(1);
  const storeRef = db.doc(`stores/${storeId}`);
  const store = await storeRef.get();
  await Promise.all([
    db.doc(`admin/usage/stores/${storeId}`).set(update, { merge: true }),
    ...(store.exists ? [storeRef.update({ lastActiveAt: FieldValue.serverTimestamp() })] : []),
  ]);
}

const SUPER_ADMIN_EMAIL = 'admin@mediveu.com';

export function isSuperAdminClaims(decoded) {
  if (decoded.admin === true) return true;
  return String(decoded.email || '').toLowerCase() === SUPER_ADMIN_EMAIL;
}

export async function authenticateSuperAdmin(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error('Sign in with the Super Admin Firebase account to continue.'), { statusCode: 401 });
  const decoded = await (await import('firebase-admin/auth')).getAuth(firebaseApp).verifyIdToken(token);
  if (!isSuperAdminClaims(decoded)) {
    const shownEmail = String(decoded.email || 'unknown email').slice(0, 120);
    throw Object.assign(new Error(`This Firebase account (${shownEmail}) is not authorized for Super Admin access. It needs the admin custom claim or the ${SUPER_ADMIN_EMAIL} email.`), { statusCode: 403 });
  }
  return decoded;
}

export function razorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw Object.assign(new Error('Online payments are not configured.'), { statusCode: 503 });
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keyId, keySecret };
}

export async function requireOwner(uid) {
  const userSnap = await db.doc(`users/${uid}`).get();
  if (!userSnap.exists || !userSnap.get('storeId')) throw Object.assign(new Error('Your store profile is not ready.'), { statusCode: 409 });
  const storeId = userSnap.get('storeId');
  const member = await db.doc(`stores/${storeId}/members/${uid}`).get();
  if (!member.exists || member.get('role') !== 'owner' || member.get('status') !== 'active') {
    throw Object.assign(new Error('Only the active store owner can manage a subscription.'), { statusCode: 403 });
  }
  return { userSnap, storeId };
}

export async function requireStoreAccess(uid) {
  const user = await db.doc(`users/${uid}`).get();
  const storeId = String(user.get('storeId') || '');
  if (!storeId) throw Object.assign(new Error('Your store profile is not ready.'), { statusCode: 403 });
  const [member, store, entitlement] = await Promise.all([
    db.doc(`stores/${storeId}/members/${uid}`).get(),
    db.doc(`stores/${storeId}`).get(),
    db.doc(`storeEntitlements/${storeId}`).get(),
  ]);
  if (!member.exists || member.get('status') !== 'active' || member.get('permissions')?.isActive === false
    || !store.exists || store.get('status') === 'Suspended' || !store.get('ownerUid')
    || entitlement.get('ownerUid') !== store.get('ownerUid') || !hasActiveEntitlement(entitlement.data())) {
    throw Object.assign(new Error('Plan verification or upgrade is required.'), { statusCode: 403 });
  }
  return storeId;
}

export function handleError(res, error) {
  const authError = String(error?.code || '').startsWith('auth/') || error?.statusCode === 401;
  const statusCode = Number(error?.statusCode) || (authError ? 401 : 500);
  if (statusCode >= 500) console.error('API request failed.', { code: error?.code, statusCode });
  const message = authError ? 'Your sign-in session expired. Sign in again and retry.'
    : statusCode >= 500 ? 'The request could not be completed. Please retry.' : error.message;
  respond(res, statusCode, { error: message });
}

export function safeEqualHex(left, right) {
  if (!/^[a-f\d]{64}$/i.test(String(left || '')) || !/^[a-f\d]{64}$/i.test(String(right || ''))) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

export function millis(value) {
  if (value?.toMillis) return value.toMillis();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value) || 0;
  return 0;
}

export { FieldValue, Timestamp, crypto };
