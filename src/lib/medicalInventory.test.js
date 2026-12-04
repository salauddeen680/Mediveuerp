import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBillBatchChanges, calculateLooseUnitPrice, deductFefoBatches, findSaltSubstitutes } from './medicalInventory.js';

test('loose tablet price prorates pack price and computes GST exactly', () => {
  assert.deepEqual(calculateLooseUnitPrice(100, 10, 3, 12), { taxable: 30, tax: 3.6, total: 33.6 });
});

test('FEFO deduction drains earliest valid batch first and splits across batches', () => {
  const result = deductFefoBatches([
    { batchNo: 'LATE', expiryDate: '2027-12-01', qty: 4 },
    { batchNo: 'EARLY', expiryDate: '2027-01-01', qty: 2 },
  ], 5);
  assert.deepEqual(result.deductions.map(({ batchNo, qty }) => [batchNo, qty]), [['EARLY', 2], ['LATE', 3]]);
  assert.deepEqual(result.batches.map(({ qty }) => qty), [1, 0]);
});

test('FEFO refuses to deduct more units than available', () => {
  assert.throws(() => deductFefoBatches([{ qty: 1 }], 2), /Insufficient batch stock/);
});

test('invoice batch allocation deducts FEFO stock and persists split allocations', () => {
  const result = applyBillBatchChanges([
    { batchNo: 'B1', expiryDate: '2027-01-01', qty: 2 },
    { batchNo: 'B2', expiryDate: '2028-01-01', qty: 3 },
  ], [], [{ id: 'line-1', inventoryId: 'medicine', qty: 3 }], 'medicine');
  assert.deepEqual(result.batches.map((batch) => batch.qty), [0, 2]);
  assert.deepEqual(result.allocations[0].items.map(({ batchNo, qty }) => [batchNo, qty]), [['B1', 2], ['B2', 1]]);
});

test('substitute finder matches composition and excludes out-of-stock items', () => {
  const results = findSaltSubstitutes({ id: 'a', composition: 'acetaminophen' }, [
    { id: 'b', salt: 'Acetaminophen', qty: 2 }, { id: 'c', composition: 'acetaminophen', qty: 0 },
  ]);
  assert.deepEqual(results.map((item) => item.id), ['b']);
});
