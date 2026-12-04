const DB_NAME = 'mediveu-held-bills';
const DB_VERSION = 1;
const STORE_NAME = 'heldBills';

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Held bills require IndexedDB.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
      store.createIndex('storeId', 'storeId', { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Held bills could not be loaded.'));
  });
}

export async function holdBill(storeId, bill) {
  if (!storeId) throw new Error('An active store is required to hold a bill.');
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const record = { ...bill, id, storeId, key: `${storeId}:${id}`, heldAt: Date.now() };
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(record);
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
    return record;
  } finally { database.close(); }
}

export async function listHeldBills(storeId) {
  if (!storeId) return [];
  const database = await openDatabase();
  try {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index('storeId').getAll(IDBKeyRange.only(storeId));
    return await new Promise((resolve, reject) => { request.onsuccess = () => resolve((request.result || []).sort((a, b) => a.heldAt - b.heldAt)); request.onerror = () => reject(request.error); });
  } finally { database.close(); }
}

export async function removeHeldBill(storeId, id) {
  if (!storeId || !id) return;
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(`${storeId}:${id}`);
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
  } finally { database.close(); }
}
