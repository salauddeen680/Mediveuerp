import test from 'node:test';
import assert from 'node:assert/strict';
import { matchPackScan, normalizeExpiry, normalizeMrp, normalizePackScan } from './packScanMatcher.js';

test('normalizes safe MRP values from rupee and comma formatted text', () => {
  assert.equal(normalizeMrp('₹1,249.50'), 1249.5);
  assert.equal(normalizeMrp('MRP 35'), 35);
  assert.equal(normalizeMrp('not a price'), null);
  assert.equal(normalizeMrp(Number.NaN), null);
});

test('normalizes MM/YY and MM/YYYY expiry to the last valid day', () => {
  assert.equal(normalizeExpiry('02/27'), '2027-02-28');
  assert.equal(normalizeExpiry('04/2028'), '2028-04-30');
  assert.equal(normalizeExpiry('13/27'), '');
});

test('matches existing inventory by product name or salt', () => {
  const inventory = [{ id: 'p1', name: 'Paracetamol 650 mg Tablet', composition: 'Paracetamol', qty: 12 }];
  assert.equal(matchPackScan({ name: 'Paracetamol 650mg' }, inventory).matches[0].item.id, 'p1');
  assert.equal(matchPackScan({ name: 'Unknown', saltComposition: 'Paracetamol' }, inventory).isExisting, true);
});

test('returns a clean new-item fallback when no inventory match exists', () => {
  const result = matchPackScan({ name: 'New Medicine', mrp: '₹32' }, []);
  assert.equal(result.isExisting, false);
  assert.deepEqual(result.matches, []);
  assert.equal(result.scan.mrp, 32);
});

test('blank or corrupt OCR output normalizes without throwing or leaking NaN', () => {
  assert.deepEqual(normalizePackScan(null), { name: '', mrp: null, batchNo: '', expiryDate: '', saltComposition: '', packSize: '', confidence: 0 });
  assert.equal(matchPackScan({ name: '<script>', mrp: 'NaN', confidence: 'oops' }).scan.mrp, null);
  assert.equal(matchPackScan({ name: '<script>', mrp: 'NaN', confidence: 'oops' }).scan.confidence, 0);
});
