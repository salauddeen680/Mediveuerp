import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createBillCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `B2B-${Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('')}`;
}

export function buildB2BBillPayload(bill, sellerStoreId, createdBy) {
  const buyer = bill.buyerDetails || {};
  const invoice = bill.invoiceDetails || {};
  const seller = bill.storeDetails || {};
  return {
    sellerStoreId,
    createdBy,
    invoiceNumber: String(invoice.invoiceNumber || '').slice(0, 80),
    invoiceDate: String(invoice.date || invoice.invoiceDate || '').slice(0, 20),
    placeOfSupply: String(invoice.placeOfSupply || buyer.stateName || '').slice(0, 120),
    taxMode: bill.options?.taxMode || 'intra',
    buyer: {
      businessName: String(buyer.businessName || buyer.name || '').slice(0, 160),
      gstin: String(buyer.gstin || '').slice(0, 32),
      dlNumber: String(buyer.dlNumber || '').slice(0, 48),
      phone: String(buyer.phone || '').slice(0, 40),
      address: String(buyer.address || '').slice(0, 500),
    },
    seller: {
      storeName: String(seller.storeName || '').slice(0, 160),
      gstin: String(seller.gstin || '').slice(0, 32),
    },
    totals: {
      taxableValue: Number(bill.totals?.taxableValue) || 0,
      cgst: Number(bill.totals?.cgst) || 0,
      sgst: Number(bill.totals?.sgst) || 0,
      igst: Number(bill.totals?.igst) || 0,
      gstTotal: Number(bill.totals?.gstTotal) || 0,
      grandTotal: Number(bill.totals?.grandTotal) || 0,
    },
    items: (bill.items || []).filter((item) => String(item.description || item.name || '').trim()).map((item) => ({
      name: String(item.description || item.name || '').slice(0, 180),
      brand: String(item.manufacturer || item.brand || '').slice(0, 120),
      composition: String(item.salt || item.composition || '').slice(0, 180),
      category: String(item.category || '').slice(0, 100),
      unit: String(item.unit || item.packType || '').slice(0, 50),
      packSize: String(item.packSize || '').slice(0, 50),
      barcode: String(item.barcode || '').slice(0, 80),
      sku: String(item.sku || '').slice(0, 80),
      batchNo: String(item.batch || item.batchNo || '').slice(0, 80),
      mfgDate: String(item.mfgDate || '').slice(0, 24),
      expiryDate: String(item.expiry || item.expiryDate || '').slice(0, 24),
      hsn: String(item.hsn || '').slice(0, 30),
      qty: Math.max(0, Number(item.qty) || 0),
      freeQty: Math.max(0, Number(item.free || item.freeQty) || 0),
      rate: Math.max(0, Number(item.rate) || 0),
      sellingPrice: Math.max(0, Number(item.sellingPrice) || Number(item.mrp) || Number(item.rate) || 0),
      mrp: Math.max(0, Number(item.mrp) || 0),
      discountPercent: Math.min(100, Math.max(0, Number(item.disPercent || item.discountPercent) || 0)),
      gstPercent: Math.min(100, Math.max(0, Number(item.gstPercent) || 0)),
    })),
    createdAt: serverTimestamp(),
  };
}

export async function createSharedB2BBill(bill, sellerStoreId, createdBy) {
  const payload = buildB2BBillPayload(bill, sellerStoreId, createdBy);
  if (!payload.items.length) throw new Error('Add at least one item before sharing this bill.');
  if (payload.items.length > 200) throw new Error('Share bills are limited to 200 item lines.');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const shareCode = createBillCode();
    const shareRef = doc(db, 'sharedBills', shareCode);
    try {
      await runTransaction(db, async (transaction) => {
        const existing = await transaction.get(shareRef);
        if (existing.exists()) throw Object.assign(new Error('Bill code collision. Retry sharing.'), { code: 'already-exists' });
        transaction.set(shareRef, { ...payload, shareCode });
      });
      return {
        shareCode,
        url: `${window.location.origin}/?importBill=${encodeURIComponent(shareCode)}`,
        payload: { ...payload, shareCode },
      };
    } catch (error) {
      if (error.code !== 'already-exists' || attempt === 2) throw error;
    }
  }
  throw new Error('A share code could not be created. Please retry.');
}

export function normalizeShareCode(value) {
  const raw = String(value || '').trim();
  try {
    const url = new URL(raw);
    return (url.searchParams.get('importBill') || '').trim().toUpperCase();
  } catch {
    return raw.toUpperCase();
  }
}
