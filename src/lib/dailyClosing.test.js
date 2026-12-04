import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyClosingReport, formatDailyClosingReport } from './dailyClosing.js';

test('daily closing formatter totals selected-day bills, payment split, expenses, margin and scoped counts', () => {
  const report = buildDailyClosingReport({
    storeName: 'North Shop', date: '2026-06-02',
    bills: [
      { status: 'final', createdAt: '2026-06-02T08:00:00', total: 1000, totals: { grandTotal: 1000, amountReceived: 700 }, invoiceDetails: { paymentMode: 'UPI' }, items: [{ inventoryId: 'sku-1', qty: 2, rate: 500 }] },
      { status: 'final', createdAt: '2026-06-02T09:00:00', total: 200, invoiceDetails: { paymentMode: 'Credit' } },
      { status: 'draft', createdAt: '2026-06-02T10:00:00', total: 9999 },
      { status: 'final', createdAt: '2026-06-01T10:00:00', total: 400 },
    ],
    expenses: [{ date: '2026-06-02', amount: 100 }],
    customerTransactions: [{ date: '2026-06-02', type: 'CREDIT', description: 'Payment received against due', amount: 50 }],
    inventory: [{ id: 'sku-1', qty: 4, minStock: 5, purchasePrice: 300 }],
    pendingDeliveries: 2,
  });
  assert.deepEqual(report, { storeName: 'North Shop', date: '2026-06-02', billCount: 2, grossSales: 1200, cash: 0, online: 700, due: 500, udhaariCollected: 50, expenseTotal: 100, estimatedNetProfit: 300, lowStockCount: 1, pendingDeliveries: 2 });
  const summary = formatDailyClosingReport(report);
  assert.match(summary, /North Shop · 2026-06-02/);
  assert.match(summary, /Bills: 2/);
  assert.match(summary, /Credit \/ Due: ₹500\.00/);
  assert.match(summary, /Low stock: 1 \| Pending deliveries: 2/);
});
