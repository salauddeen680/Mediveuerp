const DB_NAME = 'mediveu-offline-billing';
const DB_VERSION = 1;
const STORE_NAME = 'pendingBills';

export const offlineBillKey = (storeId, offlineId) => `${storeId}:${offlineId}`;

export async function syncBillIdempotently(record, { findExisting, persist }) {
  if (!record?.storeId || !record?.offlineId || typeof findExisting !== 'function' || typeof persist !== 'function') throw new Error('A scoped bill key and idempotent sync handlers are required.');
  if (await findExisting(record.storeId, record.offlineId)) return { synced: true, duplicate: true };
  await persist(record);
  return { synced: true, duplicate: false };
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Offline billing requires IndexedDB.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        const store = request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('storeId', 'storeId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Offline bill queue could not be opened.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}

export async function enqueueOfflineBill(storeId, bill) {
  if (!storeId) throw new Error('An active store is required to queue a bill.');
  const offlineId = String(bill?.offlineId || (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`));
  const record = { ...bill, offlineId, storeId, key: offlineBillKey(storeId, offlineId), queuedAt: Date.now(), syncStatus: 'pending' };
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(record);
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
    return record;
  } finally { database.close(); }
}

export async function listOfflineBills(storeId) {
  if (!storeId) return [];
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const rows = await requestResult(transaction.objectStore(STORE_NAME).index('storeId').getAll(IDBKeyRange.only(storeId)));
    return rows.sort((a, b) => a.queuedAt - b.queuedAt);
  } finally { database.close(); }
}

export async function syncOfflineBills(storeId, persistBill, findExisting) {
  if (!storeId || typeof persistBill !== 'function' || typeof findExisting !== 'function') throw new Error('Store and idempotent bill sync handlers are required.');
  const queued = await listOfflineBills(storeId);
  const results = [];
  for (const record of queued) {
    await syncBillIdempotently({ ...record, storeId }, { findExisting, persist: persistBill });
    const database = await openDatabase();
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(record.key);
      await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
    } finally { database.close(); }
    results.push(record.offlineId);
  }
  return results;
}

export async function removeOfflineBill(storeId, offlineId) {
  if (!storeId || !offlineId) throw new Error('A store and offline bill ID are required.');
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(offlineBillKey(storeId, offlineId));
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
  } finally { database.close(); }
}

export async function clearOfflineBills(storeId) {
  if (!storeId) throw new Error('An active store is required.');
  const records = await listOfflineBills(storeId);
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    records.forEach((record) => transaction.objectStore(STORE_NAME).delete(record.key));
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
  } finally { database.close(); }
}
