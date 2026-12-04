export const attendanceUnits = { Present: 1, 'Half-Day': 0.5, Absent: 0, 'Paid Leave': 1 };
const finiteNumber = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;

export function calculateSalary({ baseSalary = 0, attendance = [], monthDays, advances = 0, deductions = 0, bonus = 0, overtime = 0 }) {
  const days = Math.max(1, Math.floor(finiteNumber(monthDays) || 1));
  const units = attendance.reduce((sum, row) => sum + (attendanceUnits[row.status] ?? 0), 0);
  const payable = Math.min(days, units);
  const gross = (Math.max(0, finiteNumber(baseSalary)) / days) * payable;
  const net = gross - Math.max(0, finiteNumber(advances)) - Math.max(0, finiteNumber(deductions)) + Math.max(0, finiteNumber(bonus)) + Math.max(0, finiteNumber(overtime));
  return { payableDays: payable, gross: Math.round(gross * 100) / 100, net: Math.max(0, Math.round(net * 100) / 100) };
}

export function calculateLoyaltyPoints(amount, pointsPerHundred = 1) {
  const spend = Math.max(0, finiteNumber(amount));
  const rate = Math.max(0, finiteNumber(pointsPerHundred));
  return Math.floor((spend / 100) * rate);
}

export function buildUpiPayload({ upiId, payeeName, amount, invoiceNo }) {
  if (!String(upiId || '').trim()) return '';
  const params = new URLSearchParams({ pa: String(upiId).trim(), pn: String(payeeName || 'Store').trim(), am: Math.max(0, finiteNumber(amount)).toFixed(2), cu: 'INR', tn: String(invoiceNo || 'Invoice') });
  return `upi://pay?${params.toString()}`;
}

export function buildOnlineBill(order, storeId, billId, createdBy = 'online-store') {
  if (!order || order.convertedToBillId || order.status === 'Converted') throw new Error('This order has already been converted.');
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) throw new Error('An order must contain at least one item.');
  const normalizedItems = items.map((item) => {
    const qty = Number(item.qty);
    const rate = Number(item.rate ?? item.price);
    if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0 || !Number.isFinite(rate) || rate < 0 || !item.inventoryId) throw new Error('An order line is invalid.');
    return { ...item, qty, rate, price: rate };
  });
  const deliveryFee = Math.max(0, finiteNumber(order.deliveryFee));
  const calculatedTotal = normalizedItems.reduce((sum, item) => sum + item.qty * item.rate, 0) + deliveryFee;
  const total = finiteNumber(order.total);
  if (total < 0 || Math.abs(calculatedTotal - total) > 0.01) throw new Error('Order total is invalid.');
  return { id: billId, status: 'final', source: 'online_order', onlineOrderId: order.id, inventoryIds: normalizedItems.map((item) => String(item.inventoryId)), invoiceDetails: { invoiceNumber: `WEB-${String(order.id).slice(-8).toUpperCase()}`, date: new Date().toISOString().slice(0, 10), paymentMode: order.paymentPreference === 'Pay via UPI' ? 'UPI' : 'Cash', docType: 'invoice' }, buyerDetails: { name: String(order.customerName || '').trim(), phone: String(order.customerPhone || '').trim(), address: String(order.address || '').trim() }, items: normalizedItems, totals: { grandTotal: total, amountReceived: 0, balanceDue: total }, paymentStatus: 'Unpaid', createdBy, createdByUid: createdBy, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), storeId };
}
