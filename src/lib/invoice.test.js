import test from 'node:test';
import assert from 'node:assert/strict';
import { calcLine, calcTotals, normalizeBuyerDetails } from './invoice.js';

const percentItem = (gstPercent) => ({ description: 'Test item', qty: 1, rate: 100, gstPercent });

test('custom GST rates calculate exact rounded line totals and tax splits', () => {
  for (const rate of [0, 3, 12, 18, 28, 40, 2.5]) {
    const line = calcLine(percentItem(rate));
    const expectedTax = Math.round((rate + Number.EPSILON) * 100) / 100;
    assert.equal(line.gst, expectedTax);
    assert.equal(line.total, 100 + expectedTax);
    const intra = calcTotals([percentItem(rate)], { taxMode: 'intra' });
    assert.equal(intra.cgst, expectedTax / 2);
    assert.equal(intra.sgst, expectedTax / 2);
    assert.equal(intra.grandTotal, Math.round(100 + expectedTax));
    const inter = calcTotals([percentItem(rate)], { taxMode: 'inter' });
    assert.equal(inter.igst, expectedTax);
    assert.equal(intra.cgst + intra.sgst, intra.gstTotal);
    const withoutTax = calcTotals([percentItem(rate)], { taxMode: 'none' });
    assert.equal(withoutTax.gstTotal, 0);
    assert.equal(withoutTax.grandTotal, 100);
  }
  const unevenPaise = calcTotals([{ description: 'Uneven split', qty: 1, rate: 101, gstPercent: 5 }]);
  assert.equal(unevenPaise.gstTotal, 5.05);
  assert.equal(unevenPaise.cgst, 2.53);
  assert.equal(unevenPaise.sgst, 2.52);
  assert.equal(unevenPaise.cgst + unevenPaise.sgst, unevenPaise.gstTotal);
});

test('optional customer details remain optional on walk-in bills and normalize when entered', () => {
  assert.deepEqual(normalizeBuyerDetails({ name: '', phone: '', address: '', gstin: '' }), {
    name: 'Cash Customer', phone: '', address: '', gstin: '',
  });
  assert.deepEqual(normalizeBuyerDetails({ name: '  Asha Medicos  ', phone: ' 9876543210 ', address: ' Shop 2 ', gstin: ' 29ABCDE1234F1Z5 ' }), {
    name: 'Asha Medicos', phone: '9876543210', address: 'Shop 2', gstin: '29ABCDE1234F1Z5',
  });
});

test('invoice calculations never return NaN for missing or malformed values', () => {
  const totals = calcTotals([
    { description: 'Missing amounts' },
    { description: 'Malformed', qty: 'not-a-number', rate: Number.NaN, gstPercent: Number.POSITIVE_INFINITY },
    { description: 'Large overflow guard', qty: Number.MAX_VALUE, rate: Number.MAX_VALUE, gstPercent: 40 },
  ]);
  for (const value of Object.values(totals).filter((value) => typeof value === 'number')) assert.ok(Number.isFinite(value));
  assert.equal(calcLine({ qty: 'bad', rate: Infinity, gstPercent: NaN }).total, 0);
});
