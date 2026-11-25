import React, { useState } from 'react';
import { FileDown } from 'lucide-react';
import { getDocs } from 'firebase/firestore';
import { storeCollection } from '../lib/storeAccess';
import { exportRecords } from '../utils/recordExport';

export default function RecordExportButtons({ user, type = 'inventory', canViewPurchaseRateAndProfit = false, showToast }) {
  const [busy, setBusy] = useState(false);
  const title = type === 'purchases' ? 'Purchases' : 'Inventory';

  const handleExport = async (format) => {
    if (!user?.storeId || busy) return;
    setBusy(true);
    try {
      const snapshot = await getDocs(storeCollection(user.storeId, type));
      const rows = type === 'purchases'
        ? snapshot.docs.flatMap((doc) => {
          const purchase = doc.data();
          return (purchase.items || []).map((item) => ({
            Supplier: purchase.billDetails?.supplierName || purchase.supplierName || '',
            GSTIN: purchase.billDetails?.supplierGstin || '',
            Invoice: purchase.billDetails?.invoiceNumber || '',
            Date: purchase.billDetails?.invoiceDate || '',
            Payment: purchase.paymentMode || '',
            Medicine: item.name || '', Manufacturer: item.manufacturer || '', Composition: item.composition || '',
            HSN: item.hsn || '', Batch: item.batchNo || item.batch || '', Expiry: item.expiryDate || item.expiry || '',
            Qty: item.qty || 0, 'Free Qty': item.freeQty || 0,
            ...(canViewPurchaseRateAndProfit ? { 'PTR / Rate': item.ptr ?? item.rate ?? 0 } : {}),
            MRP: item.mrp || 0, 'Discount %': item.discountPercent || 0, 'GST %': item.gstPercent || 0,
            'Line Total': Number(item.lineTotal) || Number(item.qty || 0) * Number(item.ptr ?? item.rate ?? 0) * (1 - Number(item.discountPercent || 0) / 100) * (1 + Number(item.gstPercent || 0) / 100),
          }));
        })
        : snapshot.docs.map((doc) => {
          const item = doc.data();
          const row = {
            Medicine: item.name || '', Manufacturer: item.manufacturer || '', Composition: item.composition || '',
            Barcode: item.barcode || '', HSN: item.hsn || '', Batch: item.batchNo || '', Expiry: item.expiryDate || '',
            Quantity: item.qty || 0, MRP: item.mrp || 0, 'GST %': item.gstPercent || 0,
          };
          if (canViewPurchaseRateAndProfit) row['Purchase Rate'] = item.rate || 0;
          return row;
        });
      await exportRecords(rows, title, format);
    } catch (error) {
      showToast?.(error.message || `${title} could not be exported.`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return <div className="flex flex-wrap items-center gap-1.5" aria-label={`${title} export formats`}>
    <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-400"><FileDown size={14} /> Export</span>
    {['PDF', 'Excel', 'CSV'].map((format) => <button key={format} type="button" disabled={busy} onClick={() => handleExport(format)} className="rounded-lg border border-white/10 px-2.5 py-2 text-xs font-bold text-slate-300 hover:bg-white/5 disabled:opacity-50">{busy ? 'Preparing…' : format}</button>)}
  </div>;
}
