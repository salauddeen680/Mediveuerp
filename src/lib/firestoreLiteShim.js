import * as lite from 'firebase/firestore/lite';

export * from 'firebase/firestore/lite';

function ensureMetadata(snap) {
  if (snap && !snap.metadata) {
    try {
      Object.defineProperty(snap, 'metadata', {
        value: {
          fromCache: false,
          hasPendingWrites: false,
          isEqual: () => false,
        },
        configurable: true,
      });
    } catch {
      // Ignore if snapshot object is non-extensible
    }
  }
  return snap;
}

export function initializeFirestore(app, settings = {}) {
  const safeSettings = {};
  if (settings && typeof settings === 'object') {
    if (settings.host !== undefined) safeSettings.host = settings.host;
    if (settings.ssl !== undefined) safeSettings.ssl = settings.ssl;
    if (settings.ignoreUndefinedProperties !== undefined) {
      safeSettings.ignoreUndefinedProperties = settings.ignoreUndefinedProperties;
    }
  }
  return lite.initializeFirestore(app, safeSettings);
}

export async function getDoc(reference) {
  const snap = await lite.getDoc(reference);
  return ensureMetadata(snap);
}

export async function getDocs(query) {
  const snap = await lite.getDocs(query);
  if (snap && Array.isArray(snap.docs)) {
    snap.docs.forEach(ensureMetadata);
  }
  return ensureMetadata(snap);
}

export const getDocFromServer = getDoc;
export const getDocsFromServer = getDocs;
export const getDocFromCache = getDoc;
export const getDocsFromCache = getDocs;
export const getCountFromServer = lite.getCountFromServer || lite.getCount;
export const getAggregateFromServer = lite.getAggregateFromServer || lite.getAggregate;

export const CACHE_SIZE_UNLIMITED = -1;
export const memoryLocalCache = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const persistentSingleTabManager = () => ({});
export const enableIndexedDbPersistence = async () => {};
export const enableMultiTabIndexedDbPersistence = async () => {};
export const clearIndexedDbPersistence = async () => {};
export const enableNetwork = async () => {};
export const disableNetwork = async () => {};
export const waitForPendingWrites = async () => {};
export const onSnapshotsInSync = () => () => {};
