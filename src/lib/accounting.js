const amount = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const billLines = (bill) => bill?.items || bill?.lineItems || [];
const recordDate = (record) => String(record?.invoiceDetails?.date || record?.date || '').slice(0, 10);

export function calculateProfitAndLoss({ bills = [], returns = [], expenses = [], inventory = [], payroll = [], startDate = '', endDate = '' } = {}) {
  const within = (record) => { const date = recordDate(record); return (!startDate || date >= startDate) && (!endDate || date <= endDate); };
  const completed = bills.filter((bill) => bill.status !== 'draft' && within(bill));
  const sales = completed.reduce((sum, bill) => sum + amount(bill.totals?.grandTotal ?? bill.total), 0);
  const salesReturns = returns.filter((entry) => entry.type === 'sales_return' && within(entry)).reduce((sum, entry) => sum + amount(entry.total ?? entry.amount), 0);
  const revenue = sales - salesReturns;
  const inventoryById = new Map(inventory.map((item) => [item.id, item]));
  const costOfGoodsSold = completed.reduce((sum, bill) => sum + billLines(bill).reduce((lineSum, line) => {
    const item = inventoryById.get(line.inventoryId || line.productId) || {};
    const quantity = amount(line.qty ?? line.quantity);
    return lineSum + quantity * amount(line.purchasePrice ?? line.purchaseRate ?? item.purchasePrice ?? item.rate);
  }, 0), 0);
  const operatingExpenses = expenses.filter(within).reduce((sum, expense) => sum + amount(expense.amount), 0)
    + payroll.filter(within).reduce((sum, entry) => sum + amount(entry.amount ?? entry.netPay), 0);
  const grossProfit = revenue - costOfGoodsSold;
  return { sales, salesReturns, revenue, costOfGoodsSold, grossProfit, operatingExpenses, netProfit: grossProfit - operatingExpenses };
}

export function calculateCashBalances({ bills = [], cashbook = [], expenses = [], supplierTransactions = [], customerTransactions = [] } = {}) {
  const balances = { Cash: 0, UPI: 0, Bank: 0 };
  const modeFromDescription = (description, fallback = 'Cash') => String(description || '').match(/\((Cash|UPI|Bank)\)/i)?.[1] || fallback;
  const add = (mode, delta) => { const key = Object.keys(balances).find((entry) => entry.toLowerCase() === String(mode || 'Cash').toLowerCase()) || 'Cash'; balances[key] += amount(delta); };
  const customerReceiptsByBill = new Map();
  customerTransactions.filter((entry) => entry.type === 'CREDIT').forEach((entry) => {
    const mode = modeFromDescription(entry.description);
    if (entry.billId) {
      const rows = customerReceiptsByBill.get(entry.billId) || [];
      rows.push({ mode, amount: amount(entry.amount) });
      customerReceiptsByBill.set(entry.billId, rows);
    } else add(mode, amount(entry.amount));
  });
  bills.filter((bill) => bill.status !== 'draft').forEach((bill) => {
    const receipts = customerReceiptsByBill.get(bill.id);
    if (receipts?.length) receipts.forEach((receipt) => add(receipt.mode, receipt.amount));
    else add(bill.invoiceDetails?.paymentMode || 'Cash', amount(bill.options?.amountReceived ?? bill.totals?.grandTotal));
  });
  cashbook.forEach((entry) => {
    const sign = entry.type === 'owner_out' || entry.type === 'cash_refund' ? -1 : 1;
    add(entry.mode || 'Cash', sign * amount(entry.amount));
  });
  expenses.forEach((entry) => add(entry.mode || 'Cash', -amount(entry.amount)));
  supplierTransactions.filter((entry) => entry.type === 'CREDIT').forEach((entry) => add(modeFromDescription(entry.description), -amount(entry.amount)));
  return balances;
}

export function calculateGstr3b({ bills = [], purchases = [], returns = [], startDate = '', endDate = '' } = {}) {
  const within = (record) => { const date = recordDate(record); return (!startDate || date >= startDate) && (!endDate || date <= endDate); };
  const outward = bills.filter((bill) => bill.status !== 'draft' && within(bill)).reduce((sum, bill) => sum + amount(bill.totals?.gstTotal ?? amount(bill.totals?.cgst) + amount(bill.totals?.sgst) + amount(bill.totals?.igst)), 0);
  const inputTax = purchases.filter(within).reduce((sum, purchase) => sum + amount(purchase.totals?.gstTotal ?? purchase.gstTotal ?? purchase.tax), 0);
  const purchaseReturns = returns.filter((entry) => entry.type === 'purchase_return' && within(entry)).reduce((sum, entry) => sum + amount(entry.gstTotal ?? entry.tax), 0);
  const itc = Math.max(0, inputTax - purchaseReturns);
  return { outwardTaxableSupplies: bills.filter((bill) => bill.status !== 'draft' && within(bill)).reduce((sum, bill) => sum + amount(bill.totals?.taxableValue), 0), outwardTax: outward, itc, netPayable: Math.max(0, outward - itc) };
}
