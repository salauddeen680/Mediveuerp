import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateGstr3b, calculateProfitAndLoss } from './accounting.js';

test('P&L nets sales returns, COGS, expenses, and payroll', () => {
  const result = calculateProfitAndLoss({
    bills: [{ status: 'final', invoiceDetails: { date: '2026-11-01' }, totals: { grandTotal: 500 }, items: [{ inventoryId: 'p', qty: 2, taxableValue: 400 }] }],
    returns: [{ type: 'sales_return', date: '2026-11-02', total: 50 }],
    inventory: [{ id: 'p', purchasePrice: 100 }], expenses: [{ date: '2026-11-03', amount: 40 }], payroll: [{ date: '2026-11-04', amount: 10 }],
    startDate: '2026-11-01', endDate: '2026-11-30',
  });
  assert.deepEqual(result, { sales: 500, salesReturns: 50, revenue: 450, costOfGoodsSold: 200, grossProfit: 250, operatingExpenses: 50, netProfit: 200 });
});

test('GSTR-3B nets purchase return ITC against outward GST', () => {
  const result = calculateGstr3b({
    bills: [{ status: 'final', invoiceDetails: { date: '2026-11-10' }, totals: { taxableValue: 1000, cgst: 90, sgst: 90 } }],
    purchases: [{ date: '2026-11-10', gstTotal: 100 }],
    returns: [{ type: 'purchase_return', date: '2026-11-11', gstTotal: 20 }],
    startDate: '2026-11-01', endDate: '2026-11-30',
  });
  assert.deepEqual(result, { outwardTaxableSupplies: 1000, outwardTax: 180, itc: 80, netPayable: 100 });
});
