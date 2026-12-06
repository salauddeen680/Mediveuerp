import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { Check, FileJson, Link2, PackagePlus, Search, Upload, X } from 'lucide-react';
import { db } from '../firebase';
import { storeCollection, storeDocument } from '../lib/storeAccess';
import { normalizeShareCode } from '../lib/b2bBills';
import { readableFirebaseError } from '../lib/firebaseError';
import ImportPurchaseBill from './ImportPurchaseBill';
import { Button, lockBodyScroll } from './ui';

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function normalizeImportedPayload(value) {
  const payload = value?.payload || value;
  if (!Array.isArray(payload?.items) || payload.items.length < 1 || payload.items.length > 200) {
    throw new Error('This file does not contain a valid shared bill with 1–200 item lines.');
  }
  return { ...payload, items: payload.items.map((item) => ({
    ...item,
    name: String(item.name || item.description || '').trim(),
    qty: Number(item.qty) || 0,
    freeQty: Number(item.freeQty || item.free) || 0,
    rate: Number(item.rate || item.purchaseRate) || 0,
    sellingPrice: Number(item.sellingPrice || item.mrp || item.rate) || 0,
    mrp: Number(item.mrp) || 0,
  })).filter((item) => item.name) };
}

export default function B2BBillImport({ user, storeType = 'pharmacy', showToast, canEdit = true, canManageKhata = false, initialCode = '' }) {
  const [open, setOpen] = useState(false);
  const linkCode = initialCode || (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('importBill') || '' : '');
  const [codeInput, setCodeInput] = useState(linkCode);
  const [bill, setBill] = useState(null);
  const [rows, setRows] = useState([]);
  const [includeKhata, setIncludeKhata] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const autoOpened = useRef(false);

  useEffect(() => {
    if (!open) return undefined;
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, [open]);

  useEffect(() => {
    if (linkCode && !autoOpened.current) {
      autoOpened.current = true;
      setCodeInput(linkCode);
      setOpen(true);
    }
  }, [linkCode]);

  const setBillForReview = (nextBill) => {
    const clean = normalizeImportedPayload(nextBill);
    setBill(clean);
    setRows(clean.items.map((item, index) => ({
      ...item,
      id: `${index}-${item.sku || item.barcode || item.name}-${item.batchNo || ''}`,
      selected: true,
      sellingPrice: Number(item.sellingPrice || item.mrp || item.rate) || 0,
      mrp: Number(item.mrp) || 0,
      qty: Number(item.qty) || 0,
      freeQty: Number(item.freeQty) || 0,
    })));
  };

  const loadByCode = async (rawCode = codeInput) => {
    const shareCode = normalizeShareCode(rawCode);
    if (!/^B2B-[A-Z2-9]{6}$/.test(shareCode)) {
      setError('Enter a Bill Code such as B2B-ABC234 or paste its share link.');
      return;
    }
    setBusy(true); setError('');
    try {
      const snapshot = await getDoc(doc(db, 'sharedBills', shareCode));
      if (!snapshot.exists()) throw new Error('No shared bill was found for this code.');
      setBillForReview({ ...snapshot.data(), shareCode: snapshot.id });
      setCodeInput(shareCode);
    } catch (caught) {
      setError(readableFirebaseError(caught, 'Could not load this shared bill.'));
    } finally { setBusy(false); }
  };

  const onJsonFile = async (file) => {
    if (!file) return;
    setError(''); setBusy(true);
    try {
      if (file.size > 2_000_000) throw new Error('The JSON bill file is too large (maximum 2 MB).');
      const parsed = JSON.parse(await file.text());
      setBillForReview(parsed);
      setCodeInput(parsed.shareCode || 'Imported JSON bill');
    } catch (caught) {
      setError(caught.message || 'Could not read that JSON bill file.');
    } finally { setBusy(false); }
  };

  const updateRow = (id, field, value) => setRows((current) => current.map((row) => row.id === id ? { ...row, [field]: value } : row));

  const addToStock = async () => {
    if (!user?.storeId || !user?.uid) return setError('Your store session is not ready. Sign in and retry.');
    if (!canEdit) return setError('Your role does not have permission to add or import stock.');
    const selected = rows.filter((row) => row.selected);
    if (!selected.length) return setError('Select at least one item to import.');
    if (selected.length > 150) return setError('Import up to 150 selected items at a time.');
    if (selected.some((row) => row.qty <= 0 || row.freeQty < 0 || row.rate < 0 || row.mrp < 0 || row.sellingPrice < 0)) {
      return setError('Review each selected item: quantity must be positive and prices cannot be negative.');
    }
    setBusy(true); setError('');
    const stockRef = storeCollection(user.storeId, 'inventory');
    const candidatesByRow = await Promise.all(selected.map(async (row) => {
      const queries = [];
      if (row.barcode) queries.push(query(stockRef, where('barcode', '==', row.barcode)));
      if (row.sku) queries.push(query(stockRef, where('sku', '==', row.sku)));
      queries.push(query(stockRef, where('name', '==', row.name)));
      const snapshots = await Promise.all(queries.map((queryRef) => getDocs(queryRef)));
      return [...new Map(snapshots.flatMap((snapshot) => snapshot.docs).map((item) => [item.id, item])).values()];
    }));
    const purchaseRef = doc(collection(storeCollection(user.storeId, 'purchases')));
    const supplierTxnRef = doc(collection(storeCollection(user.storeId, 'supplier_transactions')));
    const importDate = new Date().toISOString().slice(0, 10);
    const sellerName = String(bill?.seller?.storeName || 'B2B supplier').trim();
    const taxableValue = selected.reduce((sum, item) => sum + item.qty * item.rate * (1 - Math.min(100, Math.max(0, Number(item.discountPercent) || 0)) / 100), 0);
    const gstTotal = selected.reduce((sum, item) => sum + item.qty * item.rate * (1 - Math.min(100, Math.max(0, Number(item.discountPercent) || 0)) / 100) * Math.max(0, Number(item.gstPercent) || 0) / 100, 0);
    const purchaseTotal = Math.round(taxableValue + gstTotal);
    const purchaseTotals = bill?.taxMode === 'inter'
      ? { taxableValue, igst: gstTotal, cgst: 0, sgst: 0, gstTotal, grandTotal: purchaseTotal }
      : { taxableValue, igst: 0, cgst: gstTotal / 2, sgst: gstTotal / 2, gstTotal, grandTotal: purchaseTotal };
    try {
      await runTransaction(db, async (transaction) => {
        const matches = [];
        const currentCandidatesByRow = await Promise.all(candidatesByRow.map(async (candidates) => Promise.all(candidates.map((candidate) => transaction.get(candidate.ref)))));
        selected.forEach((row, index) => {
          const candidates = currentCandidatesByRow[index];
          const normalizedBatch = String(row.batchNo || 'N/A').trim().toUpperCase() || 'N/A';
          const match = candidates.find((candidate) => {
            if (!candidate.exists()) return false;
            const existing = candidate.data();
            const batchMatches = (String(existing.batchNo || 'N/A').trim().toUpperCase() || 'N/A') === normalizedBatch;
            const barcodeMatches = row.barcode && String(existing.barcode || '').trim() === row.barcode;
            const skuMatches = row.sku && String(existing.sku || '').trim() === row.sku;
            const nameMatches = String(existing.name || '').trim().toLowerCase() === row.name.toLowerCase() && batchMatches;
            return barcodeMatches || skuMatches || nameMatches;
          });
          matches.push({ row, match: match?.exists() ? match : null, batchNo: normalizedBatch });
        });

        let supplier = null;
        if (includeKhata && canManageKhata) {
          const supplierSnapshot = await transaction.get(query(storeCollection(user.storeId, 'suppliers'), where('name', '==', sellerName)));
          supplier = supplierSnapshot.docs[0] || null;
        }

        matches.forEach(({ row, match, batchNo }) => {
          const ref = match ? storeDocument(user.storeId, 'inventory', match.id) : doc(stockRef);
          const existing = match?.data() || {};
          const qtyToAdd = row.qty + row.freeQty;
          const fields = {
            qty: (Number(existing.qty) || 0) + qtyToAdd,
            rate: row.rate,
            mrp: row.mrp,
            sellingPrice: row.sellingPrice,
            expiryDate: row.expiryDate || existing.expiryDate || '',
            updatedAt: serverTimestamp(),
          };
          if (match) transaction.update(ref, fields);
          else transaction.set(ref, {
            name: row.name,
            barcode: row.barcode || '',
            sku: row.sku || '',
            category: row.category || '',
            unit: row.unit || 'piece',
            manufacturer: row.brand || row.manufacturer || '',
            composition: row.composition || '',
            mfgDate: row.mfgDate || '',
            hsn: row.hsn || '',
            batchNo,
            qty: qtyToAdd,
            rate: row.rate,
            sellingPrice: row.sellingPrice,
            mrp: row.mrp,
            gstPercent: Number(row.gstPercent) || 0,
            expiryDate: row.expiryDate || '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });

        if (includeKhata && canManageKhata) {
          const supplierRef = supplier?.ref || doc(collection(storeCollection(user.storeId, 'suppliers')));
          if (!supplier) transaction.set(supplierRef, { name: sellerName, gstin: bill?.seller?.gstin || '', phone: '', address: '', createdAt: serverTimestamp() });
          const supplierId = supplier?.id || supplierRef.id;
          const total = purchaseTotals.grandTotal;
          transaction.set(purchaseRef, {
            billDetails: { supplierId, supplierName: sellerName, supplierGstin: bill?.seller?.gstin || '', invoiceNumber: String(bill?.invoiceNumber || bill?.shareCode || 'B2B import'), invoiceDate: bill?.invoiceDate || importDate, paymentMode: 'Credit' },
            items: selected.map((item) => ({ name: item.name, sku: item.sku || '', category: item.category || '', unit: item.unit || 'piece', manufacturer: item.brand || '', composition: item.composition || '', batch: item.batchNo || 'N/A', expiry: item.expiryDate || '', qty: item.qty, freeQty: item.freeQty, ptr: item.rate, mrp: item.mrp, sellingPrice: item.sellingPrice, discountPercent: item.discountPercent || 0, gstPercent: item.gstPercent || 0, hsn: item.hsn || '' })),
            totals: purchaseTotals, paidAmount: 0, balanceDue: total,
            createdBy: user.uid, createdByUid: user.uid, createdByName: user.displayName || user.email || 'Store staff',
            importedFromBillCode: bill?.shareCode || '', createdAt: serverTimestamp(),
          });
          transaction.set(supplierTxnRef, { supplierId, supplierName: sellerName, type: 'DEBIT', amount: total, description: `B2B Bill ${bill?.shareCode || bill?.invoiceNumber || ''}`, date: importDate, timestamp: serverTimestamp() });
        }
      });
      showToast?.(includeKhata && canManageKhata ? 'B2B bill added to inventory and Purchase Entry.' : 'B2B bill added to inventory.');
      setOpen(false); setBill(null); setRows([]);
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('importBill');
      window.history.replaceState({}, '', nextUrl.toString());
    } catch (caught) {
      setError(readableFirebaseError(caught, 'The bill was not imported. Inventory was not changed.'));
    } finally { setBusy(false); }
  };

  return <>
    <Button type="button" variant="secondary" onClick={() => { setOpen(true); setError(''); }} disabled={!canEdit}>
      <PackagePlus size={16} /> Import B2B Bill (Bill-to-Bill)
    </Button>
    {open && <div className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="b2b-import-title">
      <section className="flex max-h-[88dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-950 text-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-white/10 p-4 sm:p-5">
          <div><p className="text-xs font-bold uppercase tracking-widest text-brand-sky">Receive stock</p><h2 id="b2b-import-title" className="mt-1 text-lg font-black">Import bill-to-bill</h2><p className="mt-1 text-xs text-slate-400">Review items before anything is added to your inventory.</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close B2B import" className="rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {!bill && <div className="grid gap-4">
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void loadByCode(); }}>
              <label htmlFor="b2b-share-code" className="sr-only">Bill code or share link</label>
              <div className="relative min-w-0 flex-1"><Link2 size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input id="b2b-share-code" value={codeInput} onChange={(event) => setCodeInput(event.target.value)} placeholder="Paste Bill Code or share link" className="w-full rounded-xl border border-white/10 bg-ink-900 py-3 pl-10 pr-3 text-sm text-white outline-none focus:border-brand-sky" /></div>
              <Button type="submit" disabled={busy}><Search size={15} /> Find Bill</Button>
              <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}><FileJson size={15} /> Upload JSON</Button>
              <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={(event) => { void onJsonFile(event.target.files?.[0]); event.target.value = ''; }} aria-label="Upload shared bill JSON file" />
            </form>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300"><p className="font-semibold text-white">Need to import a paper bill?</p><p className="mt-1 text-xs text-slate-400">Use the existing AI Bill Photo Scan or spreadsheet importer.</p><div className="mt-3"><ImportPurchaseBill user={user} storeType={storeType} showToast={showToast} canEdit={canEdit} canManageKhata={canManageKhata} /></div></div>
          </div>}
          {bill && <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div><h3 className="font-bold text-white">{bill.seller?.storeName || 'Business seller'} <span className="text-xs font-normal text-slate-400">{bill.seller?.gstin ? `· GSTIN ${bill.seller.gstin}` : ''}</span></h3><p className="mt-1 text-xs text-slate-400">Bill {bill.shareCode || codeInput} · Invoice {bill.invoiceNumber || '—'} · {bill.invoiceDate || 'Date not provided'}</p></div>
              <button type="button" onClick={() => { setBill(null); setRows([]); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5">Change bill</button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="min-w-[900px] w-full text-left text-xs">
                <thead className="bg-white/[0.05] text-[10px] uppercase tracking-wide text-slate-400"><tr><th className="p-3">Add</th><th className="p-3">Item / Batch</th><th className="p-3">Code / GST</th><th className="p-3">Buy qty</th><th className="p-3">Free</th><th className="p-3">Buy rate</th><th className="p-3">Sell price</th><th className="p-3">MRP</th><th className="p-3">Expiry</th></tr></thead>
                <tbody className="divide-y divide-white/[0.06]">{rows.map((row) => <tr key={row.id} className={!row.selected ? 'opacity-40' : ''}>
                  <td className="p-3"><input type="checkbox" checked={row.selected} onChange={(event) => updateRow(row.id, 'selected', event.target.checked)} aria-label={`Import ${row.name}`} /></td>
                  <td className="p-3"><p className="font-semibold text-white">{row.name}</p><p className="mt-1 text-slate-400">{[row.brand, row.composition, row.batchNo && `Batch ${row.batchNo}`].filter(Boolean).join(' · ') || '—'}</p><p className="text-slate-500">HSN {row.hsn || '—'} · {row.unit || 'unit'}</p></td>
                  <td className="p-3 text-slate-300">{row.sku || row.barcode || '—'}<p className="text-slate-500">GST {row.gstPercent}%</p></td>
                  {['qty', 'freeQty', 'rate', 'sellingPrice', 'mrp'].map((field) => <td key={field} className="p-2"><input type="number" min="0" step="0.01" inputMode="decimal" value={row[field]} disabled={!row.selected} onChange={(event) => updateRow(row.id, field, Number(event.target.value))} className="w-24 rounded-md border border-white/10 bg-ink-900 px-2 py-2 text-white" aria-label={`${field} for ${row.name}`} /></td>)}
                  <td className="p-3 text-slate-300">{row.expiryDate || '—'}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {canManageKhata && <label className="flex items-start gap-2 rounded-xl border border-white/10 p-3 text-sm"><input type="checkbox" checked={includeKhata} onChange={(event) => setIncludeKhata(event.target.checked)} className="mt-0.5" /><span><strong>Also record in Supplier Khata / Purchase Entry</strong><span className="mt-1 block text-xs text-slate-400">Adds the seller as a supplier if needed and records the supplier balance.</span></span></label>}
            <p className="text-right text-xs text-slate-400">Selected {rows.filter((row) => row.selected).length} item(s) · Invoice total {money(bill.totals?.grandTotal)}</p>
          </div>}
          {error && <p role="alert" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
        </div>
        {bill && <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 p-4"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="button" onClick={addToStock} disabled={busy || !canEdit}><Check size={15} /> {busy ? 'Adding stock…' : 'Add All to Inventory'}</Button></footer>}
      </section>
    </div>}
  </>;
}
