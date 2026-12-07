import { toNumber } from './format.js';

export const roundCurrency = (value) => {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
};

export const normalizeGstRate = (value) => Math.min(100, Math.max(0, toNumber(value)));

export function normalizeBuyerDetails(buyer = {}) {
  const source = buyer && typeof buyer === 'object' ? buyer : {};
  return {
    ...source,
    name: String(source.name || '').trim() || 'Cash Customer',
    phone: String(source.phone || '').trim(),
    address: String(source.address || '').trim(),
    gstin: String(source.gstin || '').trim(),
  };
}

export const emptyItem = () => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  inventoryId: '',
  description: '',
  salt: '',
  manufacturer: '',
  hsn: '',
  batch: '',
  expiry: '',
  packType: 'Strip',
  packSize: '',
  packRate: '',
  mrp: '',
  qty: 1,
  free: '',
  rate: '',
  disPercent: '',
  gstPercent: 12,
  unit: 'PCS',
});

export function calcLine(item = {}) {
  const qty = Math.max(0, toNumber(item.qty));
  const rate = Math.max(0, toNumber(item.rate));
  const gross = roundCurrency(qty * rate);
  const discount = roundCurrency(gross * Math.min(100, Math.max(0, toNumber(item.disPercent))) / 100);
  const taxable = roundCurrency(Math.max(0, gross - discount));
  const gst = roundCurrency(taxable * normalizeGstRate(item.gstPercent) / 100);
  return { qty, rate, gross, discount, taxable, gst, total: roundCurrency(taxable + gst) };
}

export function calcTotals(items = [], { taxMode = 'intra', extraDiscount = 0, roundOff = true } = {}) {
  if (!Array.isArray(items)) items = [];
  let gross = 0;
  let discount = 0;
  let taxableValue = 0;
  let gstTotal = 0;
  let totalQty = 0;
  const slabs = {};

  items.forEach((item) => {
    if (!item.description && !toNumber(item.rate)) return;
    const line = calcLine(item);
    gross = roundCurrency(gross + line.gross);
    discount = roundCurrency(discount + line.discount);
    taxableValue = roundCurrency(taxableValue + line.taxable);
    gstTotal = roundCurrency(gstTotal + (taxMode === 'none' ? 0 : line.gst));
    totalQty += line.qty;
    const key = taxMode === 'none' ? 0 : normalizeGstRate(item.gstPercent);
    if (!slabs[key]) slabs[key] = { rate: key, taxable: 0, gst: 0 };
    slabs[key].taxable += line.taxable;
    slabs[key].gst += line.gst;
  });

  const extra = roundCurrency(Math.min(Math.max(0, toNumber(extraDiscount)), taxableValue + gstTotal));
  const beforeRound = roundCurrency(Math.max(0, taxableValue + gstTotal - extra));
  const grandTotal = roundOff ? Math.round(beforeRound) : beforeRound;
  const isInter = taxMode === 'inter';
  const isNoTax = taxMode === 'none';
  const effectiveGst = isNoTax ? 0 : gstTotal;
  const cgst = isInter || isNoTax ? 0 : roundCurrency(effectiveGst / 2);
  const sgst = isInter || isNoTax ? 0 : roundCurrency(effectiveGst - cgst);

  return {
    gross,
    discount,
    extraDiscount: extra,
    taxableValue,
    gstTotal: effectiveGst,
    cgst,
    sgst,
    igst: isInter ? effectiveGst : 0,
    totalQty,
    roundOff: grandTotal - beforeRound,
    grandTotal,
    slabs: Object.values(slabs).sort((a, b) => a.rate - b.rate),
  };
}

export function nextInvoiceNumber(bills, prefix = 'INV') {
  const year = new Date().getFullYear().toString().slice(2);
  const literalPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${literalPrefix}-${year}-(\\d+)$`);
  const max = bills.reduce((acc, b) => {
    const m = String(b.invoiceDetails?.invoiceNumber || '').match(pattern);
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, 0);
  return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
}

const offlineInvoiceCounters = new Map();

export function nextOfflineInvoiceNumber(bills, prefix = 'INV', storeId = 'default') {
  const year = new Date().getFullYear().toString().slice(2);
  const nextFromBills = Number(nextInvoiceNumber(bills, prefix).match(/-(\\d+)$/)?.[1] || 1);
  const key = `mediveu-offline-invoice:${storeId}:${year}:${prefix}`;
  let lastReserved = offlineInvoiceCounters.get(key) || 0;
  try {
    lastReserved = Math.max(lastReserved, Number(globalThis.localStorage?.getItem(key) || 0));
  } catch {
    // Use the in-memory counter when browser storage is unavailable.
  }
  const sequence = Math.max(nextFromBills, lastReserved + 1);
  offlineInvoiceCounters.set(key, sequence);
  try {
    globalThis.localStorage?.setItem(key, String(sequence));
  } catch {
    // The in-memory counter still prevents duplicates during this app session.
  }
  return `${prefix}-${year}-${String(sequence).padStart(4, '0')}`;
}

export const DOCUMENT_TYPES = [
  { id: 'tax-invoice', label: 'Tax Invoice' },
  { id: 'bill-of-supply', label: 'Bill of Supply' },
  { id: 'cash-memo', label: 'Cash Memo' },
  { id: 'retail-bill', label: 'Retail Bill' },
  { id: 'estimate', label: 'Estimate / Quotation' },
  { id: 'proforma', label: 'Proforma Invoice' },
  { id: 'delivery-challan', label: 'Delivery Challan' },
  { id: 'credit-note', label: 'Credit Note' },
];

export const documentLabel = (id) => DOCUMENT_TYPES.find((d) => d.id === id)?.label || 'Tax Invoice';
