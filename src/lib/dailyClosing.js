import { todayISO } from './format.js';

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function recordDate(record) {
  const invoiceDate = record?.invoiceDetails?.date || record?.invoiceDetails?.invoiceDate || record?.date;
  if (typeof invoiceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) return invoiceDate;
  const timestamp = record?.createdAt || invoiceDate;
  const date = timestamp?.toDate ? timestamp.toDate() : timestamp?.seconds ? new Date(timestamp.seconds * 1000) : new Date(timestamp || 0);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

export function buildDailyClosingReport({ storeName = 'My Store', date = todayISO(), bills = [], expenses = [], customerTransactions = [], inventory = [], pendingDeliveries = 0 } = {}) {
  const todayBills = bills.filter((bill) => recordDate(bill) === date && bill.status !== 'draft' && bill.status !== 'void' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType));
  const todayExpenses = expenses.filter((expense) => recordDate(expense) === date);
  const grossSales = todayBills.reduce((sum, bill) => sum + number(bill.totals?.grandTotal ?? bill.total), 0);
  const split = { cash: 0, online: 0, due: 0 };
  const itemById = new Map(inventory.map((item) => [item.id, item]));
  const estimatedItemProfit = todayBills.reduce((sum, bill) => sum + (bill.items || bill.lineItems || []).reduce((lineSum, line) => {
    const item = itemById.get(line.inventoryId || line.productId || line.id) || {};
    const qty = number(line.qty ?? line.quantity);
    const sales = number(line.taxableValue ?? line.amount ?? line.total ?? qty * number(line.rate ?? line.price ?? line.sellingPrice));
    const cost = number(line.purchasePrice ?? line.costPrice ?? line.purchaseRate ?? item.purchasePrice ?? item.costPrice ?? item.purchaseRate);
    return lineSum + sales - cost * qty;
  }, 0), 0);
  todayBills.forEach((bill) => {
    const total = number(bill.totals?.grandTotal ?? bill.total);
    const mode = String(bill.invoiceDetails?.paymentMode || 'Cash').toLowerCase();
    const defaultReceived = mode.includes('credit') || mode.includes('due') ? 0 : Math.max(0, total - number(bill.totals?.balanceDue ?? bill.balanceDue));
    const received = Math.min(total, Math.max(0, number(bill.totals?.amountReceived ?? defaultReceived)));
    if (/upi|online|bank/.test(mode)) split.online += received;
    else if (!/credit|due/.test(mode)) split.cash += received;
    split.due += Math.max(0, total - received);
  });
  const udhaariCollected = customerTransactions.filter((entry) => recordDate(entry) === date && entry.type === 'CREDIT' && /payment received/i.test(entry.description || '')).reduce((sum, entry) => sum + number(entry.amount), 0);
  const expenseTotal = todayExpenses.reduce((sum, expense) => sum + number(expense.amount), 0);
  const lowStockCount = inventory.filter((item) => number(item.qty ?? item.stock) <= number(item.minStock ?? item.minQty ?? 10)).length;
  const report = { storeName, date, billCount: todayBills.length, grossSales, cash: split.cash, online: split.online, due: split.due, udhaariCollected, expenseTotal, estimatedNetProfit: estimatedItemProfit - expenseTotal, lowStockCount, pendingDeliveries: number(pendingDeliveries) };
  return report;
}

const money = (value) => `₹${number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function formatDailyClosingReport(report) {
  return [
    `MEDIVEU · DAILY CLOSING REPORT`,
    `${report.storeName} · ${report.date}`,
    `Bills: ${report.billCount}`,
    `Gross sales: ${money(report.grossSales)}`,
    `Cash: ${money(report.cash)} | Online / UPI: ${money(report.online)} | Credit / Due: ${money(report.due)}`,
    `Udhaari collected: ${money(report.udhaariCollected)}`,
    `Expenses: ${money(report.expenseTotal)}`,
    `Estimated net profit: ${money(report.estimatedNetProfit)}`,
    `Low stock: ${report.lowStockCount} | Pending deliveries: ${report.pendingDeliveries}`,
  ].join('\n');
}
