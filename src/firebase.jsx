import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';

const env = import.meta.env;
const firebaseEnvKeys = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];
const configuredFirebaseKeys = firebaseEnvKeys.filter((key) => String(env[key] || '').trim());
const missingFirebaseKeys = firebaseEnvKeys.filter((key) => !String(env[key] || '').trim());
export const firebaseConfigError = configuredFirebaseKeys.length > 0 && missingFirebaseKeys.length > 0
  ? `Firebase configuration is incomplete. Add all VITE_FIREBASE_* variables: ${missingFirebaseKeys.join(', ')}.`
  : null;

const firebaseConfig = configuredFirebaseKeys.length === firebaseEnvKeys.length
  ? {
      apiKey: env.VITE_FIREBASE_API_KEY.trim(),
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN.trim(),
      projectId: env.VITE_FIREBASE_PROJECT_ID.trim(),
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET.trim(),
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID.trim(),
      appId: env.VITE_FIREBASE_APP_ID.trim(),
    }
  : {
      apiKey: 'AIzaSyDjmAHxhhEmIfpmMC-glskeSHNXuVXXlBU',
      authDomain: 'mediveuerp.firebaseapp.com',
      projectId: 'mediveuerp',
      storageBucket: 'mediveuerp.firebasestorage.app',
      messagingSenderId: '203997741439',
      appId: '1:203997741439:web:a44659832e6a107d80da4a',
    };

// Reuse the existing app/Firestore instance across Vite HMR and duplicate module
// evaluation; calling initializeFirestore twice with different settings throws.
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const FIRESTORE_SINGLETON_KEY = '__mediveuFirestore__';

// Firestore 10.x persistent IndexedDB cache (especially with the multi-tab manager)
// can enter `INTERNAL ASSERTION FAILED: Unexpected state` when listeners are torn
// down and re-created rapidly while switching sections. The in-memory cache keeps
// the same listener/latency-compensation behaviour without that failure mode;
// offline billing is already handled by the app's own IndexedDB queue.
function createDb() {
  if (globalThis[FIRESTORE_SINGLETON_KEY]) return globalThis[FIRESTORE_SINGLETON_KEY];
  let firestore;
  try {
    firestore = initializeFirestore(app, {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true,
    });
  } catch (error) {
    console.warn('Firestore was already initialized; reusing the existing instance:', error?.message);
    firestore = getFirestore(app);
  }
  globalThis[FIRESTORE_SINGLETON_KEY] = firestore;
  return firestore;
}

export const db = createDb();
export const auth = getAuth(app);

export function isFirestoreAssertionError(error) {
  const message = String(error?.message || error || '');
  return /INTERNAL ASSERTION FAILED|Unexpected state/i.test(message);
}
