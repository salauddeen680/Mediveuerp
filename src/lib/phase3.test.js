import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOnlineBill, buildUpiPayload, calculateLoyaltyPoints, calculateSalary } from './phase3.js';

test('salary prorates attendance, counts paid leave, half days and deductions', () => {
  const salary = calculateSalary({ baseSalary: 30000, monthDays: 30, attendance: [{ status: 'Present' }, { status: 'Half-Day' }, { status: 'Paid Leave' }], advances: 1000, bonus: 500 });
  assert.deepEqual(salary, { payableDays: 2.5, gross: 2500, net: 2000 });
});

test('loyalty accrual uses configured earn rate and floors partial points', () => {
  assert.equal(calculateLoyaltyPoints(999, 2), 19);
  assert.equal(calculateLoyaltyPoints(-50, 2), 0);
});

test('UPI payload encodes required payment details', () => {
  const url = new URL(buildUpiPayload({ upiId: 'shop@upi', payeeName: 'Mediveu Shop', amount: 123.5, invoiceNo: 'INV 10' }));
  assert.equal(url.protocol, 'upi:');
  const params = new URLSearchParams(url.search);
  assert.equal(params.get('pa'), 'shop@upi');
  assert.equal(params.get('pn'), 'Mediveu Shop');
  assert.equal(params.get('am'), '123.50');
  assert.equal(params.get('cu'), 'INR');
  assert.equal(params.get('tn'), 'INV 10');
});

test('online conversion helper builds invoice and blocks duplicate conversion', () => {
  const bill = buildOnlineBill({ id: 'order12345678', total: 250, customerName: 'A', customerPhone: '9999999999', items: [{ inventoryId: 'p1', name: 'Item', qty: 2, price: 125 }] }, 'store-a', 'bill-a');
  assert.equal(bill.source, 'online_order');
  assert.equal(bill.items[0].rate, 125);
  assert.throws(() => buildOnlineBill({ id: 'o', convertedToBillId: 'b', items: [{}], total: 1 }, 's', 'b'), /already been converted/);
  assert.throws(() => buildOnlineBill({ id: 'o', items: [{ inventoryId: 'p1', qty: 2, price: 100 }], total: 190 }, 's', 'b'), /total is invalid/);
  assert.throws(() => buildOnlineBill({ id: 'o', items: [{ inventoryId: 'p1', qty: 1.2, price: 100 }], total: 120 }, 's', 'b'), /line is invalid/);
});
