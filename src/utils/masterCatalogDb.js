const DB_NAME = 'mediveu-master-catalog';
const DB_VERSION = 1;
const STORE_NAME = 'products';
const DEFAULT_CHUNK_SIZE = 500;

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('storeName', ['storeId', 'nameLower'], { unique: false });
        store.createIndex('storeCategory', ['storeId', 'categoryLower'], { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Master catalog database could not be opened.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Catalog transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('Catalog transaction was aborted.'));
  });
}

function normalizedRecord(storeId, record, index) {
  const name = String(record?.name || record?.productName || record?.brandName || '').trim();
  if (!name) return null;
  const id = String(record.id || record.barcode || record.sku || `${name}-${index}`).trim();
  return {
    ...record,
    key: `${storeId}:${id}`,
    id,
    storeId,
    name,
    nameLower: name.toLocaleLowerCase(),
    categoryLower: String(record.category || '').toLocaleLowerCase(),
  };
}

export async function importMasterCatalog(storeId, records, onProgress = () => {}, chunkSize = DEFAULT_CHUNK_SIZE) {
  if (!storeId) throw new Error('An active store is required to import a catalog.');
  const database = await openDatabase();
  let chunk = [];
  let imported = 0;
  let processed = 0;
  const flush = async () => {
    if (!chunk.length) return;
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(transaction);
    const store = transaction.objectStore(STORE_NAME);
    chunk.forEach((record) => store.put(record));
    await done;
    imported += chunk.length;
    chunk = [];
    onProgress({ imported, processed });
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  try {
    let index = 0;
    for await (const record of records) {
      processed += 1;
      const normalized = normalizedRecord(storeId, record, index);
      index += 1;
      if (normalized) chunk.push(normalized);
      if (chunk.length >= Math.max(1, chunkSize)) await flush();
    }
    await flush();
    return { imported, processed };
  } finally {
    database.close();
  }
}

export async function searchMasterCatalog(storeId, term, { limit = 50, category = '' } = {}) {
  if (!storeId) return [];
  const query = String(term || '').trim().toLocaleLowerCase();
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const index = category ? store.index('storeCategory') : store.index('storeName');
    const prefix = category ? [storeId, String(category).toLocaleLowerCase()] : [storeId, query];
    const range = IDBKeyRange.bound(prefix, [...prefix.slice(0, -1), `${prefix[prefix.length - 1]}\uffff`]);
    const results = await new Promise((resolve, reject) => {
      const request = index.getAll(range, Math.max(1, Math.min(200, limit)));
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Catalog search failed.'));
    });
    return category && query ? results.filter((item) => item.nameLower.startsWith(query)) : results;
  } finally {
    database.close();
  }
}

export async function clearMasterCatalog(storeId) {
  if (!storeId) throw new Error('An active store is required to clear a catalog.');
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(transaction);
    const index = transaction.objectStore(STORE_NAME).index('storeName');
    const range = IDBKeyRange.bound([storeId, ''], [storeId, '\uffff']);
    index.openKeyCursor(range).onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) { transaction.objectStore(STORE_NAME).delete(cursor.primaryKey); cursor.continue(); }
    };
    await done;
  } finally {
    database.close();
  }
}
