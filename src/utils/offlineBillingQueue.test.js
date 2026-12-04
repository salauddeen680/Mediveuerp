import test from 'node:test';
import assert from 'node:assert/strict';
import { offlineBillKey, syncBillIdempotently } from './offlineBillingQueue.js';

test('offline bill key is stable and isolated by active store', () => {
  assert.equal(offlineBillKey('store-a', 'bill-1'), 'store-a:bill-1');
  assert.notEqual(offlineBillKey('store-a', 'bill-1'), offlineBillKey('store-b', 'bill-1'));
});

test('offline sync skips a bill already applied for the same idempotency key', async () => {
  let writes = 0;
  const result = await syncBillIdempotently({ storeId: 'store-a', offlineId: 'bill-1' }, {
    findExisting: async (storeId, offlineId) => storeId === 'store-a' && offlineId === 'bill-1',
    persist: async () => { writes += 1; },
  });
  assert.deepEqual(result, { synced: true, duplicate: true });
  assert.equal(writes, 0);
});
