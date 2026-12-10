import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { CameraSource, compressImage, pickImage } from '../lib/imageScan';
import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { Camera, Check, FileSpreadsheet, FileText, Loader2, Plus, ScanLine, Trash2, Upload, X } from 'lucide-react';
import { auth, db } from '../firebase';
import { storeCollection } from '../lib/storeAccess';
import { getApiUrl } from '../lib/api';
import { readableFirebaseError } from '../lib/firebaseError';
import BillCameraCapture from './BillCameraCapture';

const emptyLine = () => ({ name: '', sku: '', category: '', unit: 'piece', manufacturer: '', composition: '', batch: '', expiry: '', qty: 1, freeQty: 0, ptr: 0, mrp: 0, discountPercent: 0, gstPercent: 12, hsn: '', lineTotal: 0 });
const fields = [
  ['name', 'Product / medicine name'], ['sku', 'SKU / Product code'], ['category', 'Category'], ['unit', 'Unit'], ['manufacturer', 'Company / Manufacturer'], ['composition', 'Composition'], ['hsn', 'HSN'],
  ['batch', 'Batch'], ['expiry', 'Expiry'], ['qty', 'Qty'], ['freeQty', 'Free qty'], ['ptr', 'PTR / Rate'], ['mrp', 'MRP'],
  ['discountPercent', 'Discount %'], ['gstPercent', 'GST %'], ['lineTotal', 'Line total'],
];
const aliases = {
  name: ['medicine name', 'product name', 'item name', 'drug name', 'particulars', 'description', 'brand', 'material', 'item description', 'product description', 'medicine description', 'stock name', 'medicine', 'product', 'item'],
  sku: ['sku', 'product code', 'item code', 'stock code', 'article number', 'item no'], category: ['category', 'product category', 'item category'], unit: ['unit of measure', 'uom', 'unit', 'pack size'],
  manufacturer: ['manufacturer', 'company name', 'manufacturer name', 'brand company', 'company', 'mfr'], composition: ['salt composition', 'generic name', 'composition', 'molecule', 'salt'],
  lineTotal: ['line total', 'net amount', 'total amount', 'item total', 'amount', 'value'],
  batch: ['batch number', 'batch no', 'lot number', 'lot no', 'batch', 'b no', 'b no.'], expiry: ['expiry date', 'exp date', 'expiry month', 'expiry', 'exp'],
  qty: ['purchase qty', 'sale qty', 'received qty', 'quantity', 'qty', 'pcs', 'piece', 'strip', 'pack'], freeQty: ['free qty', 'free units', 'scheme qty', 'bonus qty', 'free', 'scheme', 'sch'],
  ptr: ['purchase rate', 'purchase price', 'taxable rate', 'cost price', 'unit rate', 'ptr rate', 'p rate', 'p.rate', 'ptr', 'rate', 'price', 'cost'], mrp: ['maximum retail price', 'retail price', 'mrp'],
  discountPercent: ['discount percent', 'discount %', 'disc %', 'dis percent', 'dis %', 'discount', 'disc'], gstPercent: ['gst percent', 'gst %', 'tax %', 'igst', 'cgst', 'gst', 'tax'], hsn: ['hsn code', 'hsn/sac', 'sac code', 'hsn'],
};
const normalizeHeader = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
const parseDate = (value) => {
  if (typeof value === 'number' && value > 0) {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`;
  }
  const raw = String(value || '').trim();
  if (!raw) return '';
  const monthYear = raw.match(/^(\d{1,2})[./-](\d{2}|\d{4})$/);
  if (monthYear) {
    const month = Number(monthYear[1]);
    const year = Number(monthYear[2].length === 2 ? `20${monthYear[2]}` : monthYear[2]);
    if (month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  }
  const match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (match) return `${match[3].length === 2 ? `20${match[3]}` : match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  return '';
};
const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function findHeaderRow(rows) {
  let best = { index: 0, score: 0 };
  rows.slice(0, 25).forEach((row, index) => {
    const headers = row.map(normalizeHeader);
    const mapping = Object.fromEntries(fields.map(([key]) => [key, headers.findIndex((header) => {
      if (!header || (key === 'qty' && /^(free|bonus|scheme)\b/.test(header))) return false;
      const candidates = aliases[key].map(normalizeHeader).sort((a, b) => b.length - a.length);
      return candidates.some((alias) => header === alias || (alias.length >= 4 && (header.startsWith(`${alias} `) || header.endsWith(` ${alias}`))));
    })]));
    const score = Object.values(mapping).filter((column) => column >= 0).length + (mapping.name >= 0 ? 4 : 0);
    if (score > best.score) best = { index, score, mapping };
  });
  return best;
}

function extractSheetHeader(rows) {
  const aliasesByField = {
    supplierName: ['supplier name', 'distributor name', 'vendor name'], supplierGstin: ['supplier gstin', 'vendor gstin', 'gstin'],
    invoiceNumber: ['invoice number', 'invoice no', 'bill number', 'bill no'], invoiceDate: ['invoice date', 'bill date'],
  };
  const found = {};
  rows.slice(0, 25).forEach((row) => row.forEach((cell, index) => {
    const raw = String(cell ?? '').trim();
    const normalized = normalizeHeader(raw.replace(/:.*/, ''));
    Object.entries(aliasesByField).forEach(([field, aliases]) => {
      if (found[field]) return;
      if (aliases.some((alias) => normalized === normalizeHeader(alias))) {
        found[field] = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1).trim() : String(row[index + 1] ?? '').trim();
      }
    });
  }));
  return found;
}

function mapRows(rows, mapping, headerIndex = 0) {
  return rows.slice(headerIndex + 1).filter((row) => row.some((cell) => String(cell ?? '').trim())).map((row) => {
    const value = (key) => mapping[key] < 0 ? '' : row[mapping[key]] ?? '';
    const rawQty = String(value('qty')).replace(/,/g, '').trim();
    return {
      ...emptyLine(), name: String(value('name')).trim(), sku: String(value('sku')).trim(), category: String(value('category')).trim(), unit: String(value('unit') || 'piece').trim(),
      manufacturer: String(value('manufacturer')).trim(), composition: String(value('composition')).trim(),
      batch: String(value('batch')).trim(), expiry: parseDate(value('expiry')),
      qty: rawQty === '' ? 1 : Number(rawQty) || 0, freeQty: Number(String(value('freeQty')).replace(/,/g, '')) || 0,
      ptr: Number(String(value('ptr')).replace(/[₹,]/g, '')) || 0, mrp: Number(String(value('mrp')).replace(/[₹,]/g, '')) || 0,
      discountPercent: Number(String(value('discountPercent')).replace(/[%,]/g, '')) || 0,
      gstPercent: Number(String(value('gstPercent')).replace(/[%,]/g, '')) || 0, hsn: String(value('hsn')).trim(),
      lineTotal: Number(String(value('lineTotal')).replace(/[₹,]/g, '')) || 0,
    };
  }).filter((item) => item.name);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The selected file could not be read.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(blob);
  });
}

export default function ImportPurchaseBill({ user, storeType = 'pharmacy', showToast, canEdit = true, canViewPurchaseRateAndProfit = false, canManageKhata = false }) {
  const itemLabel = storeType === 'retail' ? 'product' : 'medicine';
  const visibleFields = canViewPurchaseRateAndProfit ? fields : fields.filter(([key]) => key !== 'ptr');
  const essentialFields = visibleFields.filter(([key]) => ['name', 'batch', 'expiry', 'qty', 'ptr', 'mrp'].includes(key));
  const optionalItemFields = visibleFields.filter(([key]) => !['name', 'batch', 'expiry', 'qty', 'ptr', 'mrp'].includes(key));
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('scan');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [bill, setBill] = useState({ supplierName: '', supplierGstin: '', invoiceNumber: '', invoiceDate: new Date().toISOString().slice(0, 10) });
  const [supplierId, setSupplierId] = useState('');
  const [paymentMode, setPaymentMode] = useState('Paid');
  const [paidAmount, setPaidAmount] = useState('');
  const [items, setItems] = useState([]);
  const [fileName, setFileName] = useState('');
  const [sheetRows, setSheetRows] = useState([]);
  const [columnMapping, setColumnMapping] = useState(null);
  const [headerIndex, setHeaderIndex] = useState(0);
  const [cameraOpen, setCameraOpen] = useState(false);
  const pickerRef = useRef(null);

  useEffect(() => {
    if (!open || !user?.storeId) return undefined;
    let active = true;
    getDocs(storeCollection(user.storeId, 'suppliers'))
      .then((snapshot) => { if (active) setSuppliers(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }))); })
      .catch((loadError) => { if (active) setError(readableFirebaseError(loadError, 'Suppliers could not be loaded.')); });
    return () => { active = false; };
  }, [open, user?.storeId]);

  const totals = useMemo(() => items.reduce((sum, item) => {
    const taxable = Math.max(0, Number(item.qty || 0) * Number(item.ptr || 0) * (1 - Number(item.discountPercent || 0) / 100));
    return sum + taxable * (1 + Number(item.gstPercent || 0) / 100);
  }, 0), [items]);
  const close = () => { if (busy) return; setOpen(false); setError(''); };

  const parseWithAI = async (payload) => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Your sign-in session expired. Sign in again and retry.');
    let response;
    try {
      response = await fetch(getApiUrl('/api/parse-purchase-bill'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload),
      });
    } catch {
      throw new Error('Could not reach the bill scanning service. Check your connection and try again.');
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The bill could not be scanned. Try again.');
    return result;
  };

  const onFile = async (file) => {
    if (!file) return;
    setError(''); setBusy(true); setFileName(file.name);
    try {
      const fileLower = file.name.toLowerCase();
      const isSpreadsheet = /\.(csv|xlsx|xls|tsv|txt)$/i.test(fileLower) || /spreadsheet|excel|csv|tab-separated/i.test(file.type);
      const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(fileLower);
      const isPdf = file.type === 'application/pdf' || fileLower.endsWith('.pdf');
      if (isSpreadsheet) {
        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data, { type: 'array', cellDates: true, raw: false });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet) throw new Error('This spreadsheet has no readable sheet.');
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });
        if (rows.length < 2) throw new Error(`The spreadsheet needs a header row and at least one ${itemLabel} row.`);
        const detected = findHeaderRow(rows);
        const mapping = detected.mapping || Object.fromEntries(fields.map(([key]) => [key, -1]));
        const sheetHeader = extractSheetHeader(rows);
        setBill((current) => ({
          ...current,
          supplierName: sheetHeader.supplierName || current.supplierName,
          supplierGstin: sheetHeader.supplierGstin || current.supplierGstin,
          invoiceNumber: sheetHeader.invoiceNumber || current.invoiceNumber,
          invoiceDate: parseDate(sheetHeader.invoiceDate) || current.invoiceDate,
        }));
        setSheetRows(rows); setHeaderIndex(detected.index); setColumnMapping(mapping);
        if (mapping.name < 0) { setTab('mapper'); return; }
        const parsed = mapRows(rows, mapping, detected.index);
        if (!parsed.length) throw new Error(`No ${itemLabel} rows were found below the detected header.`);
        setItems(parsed); setTab('review'); return;
      }
      if (!isImage && !isPdf) throw new Error('Choose an image, PDF, CSV, TSV, TXT, XLS, or XLSX file.');
      let upload = file;
      let mimeType = isPdf ? 'application/pdf' : file.type;
      if (isImage) { upload = await compressImage(file); mimeType = 'image/jpeg'; }
      if (upload.size > 3_000_000) throw new Error('This file is too large to scan. Choose a smaller PDF or image.');
      const result = await parseWithAI({ fileData: await blobToBase64(upload), mimeType, fileName: file.name });
      setBill((current) => ({
        ...current, supplierName: result.supplierName || current.supplierName, supplierGstin: result.supplierGstin || current.supplierGstin,
        invoiceNumber: result.invoiceNumber || current.invoiceNumber, invoiceDate: parseDate(result.invoiceDate) || current.invoiceDate,
      }));
      setSupplierId('');
      setItems((result.items || []).map((item) => ({ ...emptyLine(), ...item, qty: Number(item.qty) > 0 ? Number(item.qty) : 1, batch: item.batch || '', expiry: parseDate(item.expiry) })));
      setTab('review');
    } catch (caught) {
      setError(caught.message || 'This bill could not be imported.');
    } finally { setBusy(false); }
  };

  const updateItem = (index, key, value) => setItems((current) => current.map((item, position) => position === index ? { ...item, [key]: value } : item));
  const addItem = () => setItems((current) => [...current, emptyLine()]);
  const applyColumnMapping = () => {
    const parsed = mapRows(sheetRows, columnMapping, headerIndex);
    if (!parsed.length) return setError(`No ${itemLabel} names were found in the selected column. Check your mapping.`);
    setItems(parsed); setError(''); setTab('review');
  };
  const extractSheetWithAI = async () => {
    setBusy(true); setError('');
    try {
      const text = sheetRows.map((row) => row.map((cell) => String(cell ?? '')).join('\t')).join('\n').slice(0, 180_000);
      const result = await parseWithAI({ textData: text, fileName });
      setBill((current) => ({ ...current, supplierName: result.supplierName || current.supplierName, supplierGstin: result.supplierGstin || current.supplierGstin, invoiceNumber: result.invoiceNumber || current.invoiceNumber, invoiceDate: parseDate(result.invoiceDate) || current.invoiceDate }));
      setItems((result.items || []).map((item) => ({ ...emptyLine(), ...item, qty: Number(item.qty) > 0 ? Number(item.qty) : 1, batch: item.batch || '', expiry: parseDate(item.expiry) })));
      setTab('review');
    } catch (caught) { setError(caught.message || 'The spreadsheet could not be extracted.'); }
    finally { setBusy(false); }
  };
  const openNativePicker = async (source) => {
    try {
      const file = await pickImage(source, pickerRef);
      if (file) await onFile(file);
    } catch (caught) {
      if (caught?.message?.toLowerCase().includes('cancel')) return;
      setError('Camera or gallery could not open. Check app permissions and try again.');
    }
  };
  const downloadSample = () => {
    const csv = storeType === 'retail'
      ? 'Product Name,SKU,Category,Unit,Qty,Purchase Rate,MRP,Discount %,GST %,HSN\nCoffee Mug,MUG-001,Kitchenware,piece,10,125,249,0,18,69120010\n'
      : 'Medicine Name,Batch,Expiry,Qty,Free Qty,PTR/Rate,MRP,Discount %,GST %,HSN\nPARACETAMOL 650MG,BT2401,2027-12-31,10,1,12.5,20,5,12,30049099\n';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = 'purchase-bill-sample.csv'; link.click(); URL.revokeObjectURL(link.href);
  };

  const confirmStock = async () => {
    if (!user?.storeId || !user?.uid) return setError('Your store session is not ready. Sign in and try again.');
    const resolvedSupplierName = bill.supplierName.trim() || 'Direct Stock / General Supplier';
    const selectedSupplier = suppliers.find((supplier) => supplier.id === supplierId)
      || suppliers.find((supplier) => supplier.name?.trim().toLowerCase() === resolvedSupplierName.toLowerCase());
    const cleanItems = items.map((item) => ({
      ...item, name: item.name.trim(), sku: String(item.sku || '').trim(), category: String(item.category || '').trim(), unit: String(item.unit || 'piece').trim(), batch: item.batch.trim().toUpperCase() || 'N/A',
      qty: Number(item.qty) || 0, freeQty: Number(item.freeQty) || 0, ptr: Number(item.ptr) || 0, mrp: Number(item.mrp) || 0,
      discountPercent: Number(item.discountPercent) || 0, gstPercent: Number(item.gstPercent) || 0,
    }));
    const paid = Math.min(totals, Math.max(0, String(paidAmount).trim() === '' ? paymentMode === 'Credit' ? 0 : totals : Number(paidAmount) || 0));
    if (paid < totals && !canManageKhata) return setError('Supplier credit ledger access is disabled. Ask the store owner to grant Khata permissions or mark the bill fully paid.');
    if (!cleanItems.length || cleanItems.some((item) => !item.name || item.qty < 0 || item.freeQty < 0 || item.qty + item.freeQty <= 0 || item.ptr < 0 || item.discountPercent < 0 || item.discountPercent > 100 || item.gstPercent < 0)) {
      return setError('Check each medicine name, positive quantity, price, discount, and tax before saving.');
    }
    const grouped = new Map();
    cleanItems.forEach((item) => {
      const key = `${item.name}::${item.batch}`;
      const group = grouped.get(key) || { ...item, qty: 0, freeQty: 0, weightedRate: 0, billedQty: 0 };
      group.qty += item.qty; group.freeQty += item.freeQty; group.billedQty += item.qty;
      group.weightedRate += item.qty * item.ptr * (1 - item.discountPercent / 100);
      grouped.set(key, group);
    });
    const stockLines = [...grouped.values()];
    if (stockLines.length > 450) return setError('This bill has too many unique items to save at once. Split it into smaller bills.');
    setBusy(true); setError('');
    try {
      let supplier = selectedSupplier;
      const batch = writeBatch(db);
      if (!supplier) {
        const supplierRef = doc(collection(storeCollection(user.storeId, 'suppliers')));
        supplier = { id: supplierRef.id, name: resolvedSupplierName, gstin: bill.supplierGstin.trim() };
        batch.set(supplierRef, { ...supplier, phone: '', address: '', createdAt: serverTimestamp() });
      }
      const inventoryRef = storeCollection(user.storeId, 'inventory');
      const names = [...new Set(stockLines.map((line) => line.name))];
      const inventorySnapshots = await Promise.all(Array.from({ length: Math.ceil(names.length / 30) }, (_, index) =>
        getDocs(query(inventoryRef, where('name', 'in', names.slice(index * 30, (index + 1) * 30)))),
      ));
      const inventoryByKey = new Map();
      inventorySnapshots.flatMap((snapshot) => snapshot.docs).forEach((entry) => {
        const row = entry.data();
        inventoryByKey.set(`${String(row.name || '').trim().toUpperCase()}::${String(row.batchNo || 'N/A').trim().toUpperCase() || 'N/A'}`, entry);
      });
      stockLines.forEach((line) => {
        const existing = inventoryByKey.get(`${line.name}::${line.batch}`);
        const ref = existing ? existing.ref : doc(collection(inventoryRef));
        const billedRate = line.billedQty ? line.weightedRate / line.billedQty : Number(line.ptr || 0);
        const payload = {
          qty: (Number(existing?.data().qty) || 0) + line.qty + line.freeQty,
          rate: billedRate, mrp: line.mrp, gstPercent: line.gstPercent, hsn: line.hsn,
          sku: line.sku || existing?.data().sku || '', category: line.category || existing?.data().category || '', unit: line.unit || existing?.data().unit || 'piece',
          manufacturer: line.manufacturer || existing?.data().manufacturer || '', composition: line.composition || existing?.data().composition || '',
          expiryDate: line.expiry || existing?.data().expiryDate || '', updatedAt: serverTimestamp(),
        };
        if (existing) batch.update(ref, payload);
        else batch.set(ref, { name: line.name, batchNo: line.batch, ...payload, createdAt: serverTimestamp() });
      });
      const purchaseRef = doc(collection(storeCollection(user.storeId, 'purchases')));
      const normalizedBill = { ...bill, supplierId: supplier.id, supplierName: supplier.name, supplierGstin: bill.supplierGstin || supplier.gstin || '', invoiceNumber: bill.invoiceNumber.trim() };
      batch.set(purchaseRef, {
        billDetails: normalizedBill, items: cleanItems.map(({ ptr, batch, expiry, ...item }) => ({ ...item, rate: ptr, batchNo: batch, expiryDate: expiry })),
        totals: { grandTotal: totals, taxableValue: cleanItems.reduce((sum, item) => sum + item.qty * item.ptr * (1 - item.discountPercent / 100), 0) },
        paymentMode, paidAmount: paid, balanceDue: Math.max(0, totals - paid), createdBy: user.uid, createdByUid: user.uid, createdByName: user.displayName || user.email || 'Store staff', createdAt: serverTimestamp(), source: 'bill-import', fileName,
      });
      if (canManageKhata) {
        batch.set(doc(collection(storeCollection(user.storeId, 'supplier_transactions'))), {
          supplierId: supplier.id, supplierName: supplier.name, type: 'DEBIT', amount: totals,
          description: `Purchase Bill: ${bill.invoiceNumber.trim() || 'Cash Purchase'}`, date: bill.invoiceDate, timestamp: serverTimestamp(),
        });
        if (paid > 0) batch.set(doc(collection(storeCollection(user.storeId, 'supplier_transactions'))), {
          supplierId: supplier.id, supplierName: supplier.name, type: 'CREDIT', amount: paid,
          description: `Payment made - ${bill.invoiceNumber.trim() || 'Cash Purchase'}`, date: bill.invoiceDate, timestamp: serverTimestamp(),
        });
      }
      await batch.commit();
      showToast?.(`Purchase bill saved. ${stockLines.length} stock ${stockLines.length === 1 ? 'line' : 'lines'} updated.`);
      setOpen(false); setItems([]); setFileName('');
    } catch (caught) {
      setError(readableFirebaseError(caught, 'Purchase could not be saved. No bill or stock changes were committed.'));
    } finally { setBusy(false); }
  };

  if (!canEdit) return null;
  return <>
    <button type="button" onClick={() => { setOpen(true); setTab('scan'); setError(''); }} className="inline-flex items-center justify-center gap-2 rounded-xl border border-brand-sky/30 bg-brand-sky/10 px-4 py-2.5 text-sm font-bold text-brand-sky transition hover:bg-brand-sky/15">
      <ScanLine size={17} /> Import Bill (Photo / CSV)
    </button>
    {open && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-0 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-labelledby="purchase-import-title">
      <div className="flex max-h-dvh w-full max-w-7xl flex-col overflow-hidden border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl sm:max-h-[94vh] sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-white/10 bg-slate-900 px-4 py-4 sm:px-6">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-sky">Purchases · Stock intake</p><h2 id="purchase-import-title" className="mt-1 text-xl font-black text-white">Import Purchase Bill · {itemLabel === 'product' ? 'Retail' : 'Pharmacy'}</h2></div>
          <button type="button" aria-label="Close import dialog" disabled={busy} onClick={close} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X size={20} /></button>
        </header>
        <div className="flex gap-1 border-b border-white/10 px-4 pt-3 sm:px-6" role="tablist" aria-label="Bill import method">
          <button type="button" role="tab" aria-selected={tab === 'scan'} onClick={() => setTab('scan')} className={`flex items-center gap-2 rounded-t-lg px-4 py-3 text-sm font-bold ${tab === 'scan' ? 'border-b-2 border-brand-sky text-white' : 'text-slate-400 hover:text-white'}`}><Camera size={16} /> Scan Photo / PDF</button>
          <button type="button" role="tab" aria-selected={tab === 'upload'} onClick={() => setTab('upload')} className={`flex items-center gap-2 rounded-t-lg px-4 py-3 text-sm font-bold ${tab === 'upload' ? 'border-b-2 border-brand-sky text-white' : 'text-slate-400 hover:text-white'}`}><FileSpreadsheet size={16} /> Upload CSV / Excel</button>
        </div>
        {tab === 'mapper' ? <main className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          <section className="rounded-2xl border border-white/10 bg-slate-900 p-5">
            <h3 className="text-lg font-bold text-white">Map spreadsheet columns</h3><p className="mt-1 text-sm text-slate-400">We couldn&apos;t identify the medicine-name header. Choose the matching columns below; your spreadsheet will still import.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visibleFields.map(([key, label]) => <label key={key} className="text-xs font-bold text-slate-400">{label}<select value={columnMapping?.[key] ?? -1} onChange={(event) => setColumnMapping((current) => ({ ...current, [key]: Number(event.target.value) }))} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"><option value={-1}>Not mapped</option>{(sheetRows[headerIndex] || []).map((cell, index) => <option key={index} value={index}>{String(cell || `Column ${index + 1}`).slice(0, 70)}</option>)}</select></label>)}</div>
          </section>
          <section className="overflow-x-auto rounded-xl border border-white/10 bg-slate-900"><h4 className="p-4 font-bold text-white">First five rows · preview</h4><table className="w-full min-w-max text-left text-xs"><tbody>{sheetRows.slice(headerIndex, headerIndex + 5).map((row, rowIndex) => <tr key={rowIndex} className="border-t border-white/5">{row.map((cell, columnIndex) => <td key={columnIndex} className="max-w-56 truncate px-3 py-2 text-slate-300">{String(cell ?? '')}</td>)}</tr>)}</tbody></table></section>
          <div className="flex flex-wrap gap-3"><button type="button" disabled={busy || columnMapping?.name < 0} onClick={applyColumnMapping} className="rounded-xl bg-emerald-400 px-5 py-3 font-bold text-slate-950 disabled:opacity-50">Import mapped columns</button><button type="button" disabled={busy} onClick={extractSheetWithAI} className="rounded-xl border border-brand-sky/40 px-5 py-3 font-bold text-brand-sky disabled:opacity-50">{busy ? 'Extracting…' : 'Extract with AI'}</button><button type="button" onClick={() => setTab('upload')} className="rounded-xl border border-slate-700 px-5 py-3 font-bold text-slate-300">Choose another file</button></div>
        </main> : tab !== 'review' ? <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); onFile(event.dataTransfer.files?.[0]); }} className="mx-auto max-w-3xl rounded-2xl border border-dashed border-slate-600 bg-slate-900/70 p-6 text-center sm:p-10">
            {tab === 'scan' ? <><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-sky/10 text-brand-sky"><ScanLine size={26} /></div><h3 className="text-lg font-bold text-white">Scan a supplier invoice</h3><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">Capture a clear photo or browse any image, PDF, spreadsheet, or text bill. Photos are compressed to a 1400px JPEG under 1.2 MB before secure extraction.</p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><button type="button" onClick={() => setCameraOpen(true)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-sky px-5 font-bold text-slate-950 hover:brightness-110"><Camera size={18} /> Use camera</button><button type="button" onClick={() => openNativePicker(CameraSource.PHOTOS)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-5 font-bold text-white hover:bg-white/5"><Upload size={18} /> Choose photo</button><button type="button" onClick={() => { if (pickerRef.current) { pickerRef.current.accept = '.jpg,.jpeg,.png,.webp,.heic,.pdf,.csv,.xlsx,.xls,.tsv,.txt,image/*,application/pdf,text/*'; pickerRef.current.removeAttribute('capture'); pickerRef.current.click(); } }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-5 font-bold text-white hover:bg-white/5"><FileText size={18} /> Browse files</button></div>
            </> : <><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-400/10 text-emerald-300"><FileSpreadsheet size={26} /></div><h3 className="text-lg font-bold text-white">Import a bill spreadsheet</h3><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">CSV and Excel files are parsed on your device. We’ll map familiar headers to reviewable stock fields.</p><div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><button type="button" onClick={() => { if (pickerRef.current) { pickerRef.current.accept = '.jpg,.jpeg,.png,.webp,.heic,.pdf,.csv,.xlsx,.xls,.tsv,.txt,image/*,application/pdf,text/csv'; pickerRef.current.removeAttribute('capture'); pickerRef.current.click(); } }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-5 font-bold text-slate-950 hover:brightness-110"><Upload size={18} /> Choose a bill file</button><button type="button" onClick={downloadSample} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-5 font-bold text-white hover:bg-white/5"><FileText size={17} /> Download Sample CSV</button></div><p className="mt-5 text-xs text-slate-500">Medicine Name, Batch, Expiry, Qty, Free Qty, PTR/Rate, MRP, Discount %, GST %, HSN</p></>}
            <input ref={pickerRef} type="file" className="sr-only" onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = ''; }} />
          </div>
          {busy && <p className="mt-4 flex items-center justify-center gap-2 text-sm text-brand-sky"><Loader2 className="animate-spin" size={17} /> {tab === 'scan' ? 'Reading and extracting invoice…' : 'Reading spreadsheet…'}</p>}
        </main> : <main className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          <section className="rounded-xl border border-white/10 bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-4"><div><h3 className="font-bold text-white">Review line items <span className="ml-1 text-xs font-medium text-slate-500">{items.length} rows</span></h3>{fileName && <p className="mt-1 text-xs text-slate-500">{fileName}</p>}</div><button type="button" onClick={addItem} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-sm font-bold text-brand-sky hover:bg-white/5"><Plus size={16} /> Add row</button></div>
            {!items.length ? <p className="p-8 text-center text-sm text-slate-400">No bill items found. Add a row to enter the purchase manually.</p> : <div className="grid gap-3 p-3 xl:grid-cols-2">{items.map((item, index) => <article key={index} className="rounded-xl border border-slate-700 bg-slate-950 p-4"><div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-wider text-brand-sky">{itemLabel} {index + 1}</span><button type="button" aria-label={`Delete row ${index + 1}`} onClick={() => setItems((current) => current.filter((_, position) => position !== index))} className="rounded-lg p-2 text-rose-300 hover:bg-rose-400/10"><Trash2 size={16} /></button></div><div className="grid gap-3 sm:grid-cols-2">{essentialFields.map(([key, label]) => <label key={key} className={`${key === 'name' ? 'sm:col-span-2' : ''} text-xs font-bold text-slate-400`}>{label}<input aria-label={`${label}, row ${index + 1}`} type={['qty', 'ptr', 'mrp'].includes(key) ? 'number' : key === 'expiry' ? 'date' : 'text'} min="0" step="any" value={item[key] ?? ''} onChange={(event) => updateItem(index, key, event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-brand-sky focus:outline-none" /></label>)}</div></article>)}</div>}
            <details className="border-t border-white/10 p-4">
              <summary className="cursor-pointer text-sm font-bold text-slate-300 marker:text-brand-sky">Optional Bill &amp; Tax Details</summary>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-xs font-bold text-slate-400">Supplier<select value={supplierId} onChange={(event) => { const next = suppliers.find((supplier) => supplier.id === event.target.value); setSupplierId(event.target.value); if (next) setBill((current) => ({ ...current, supplierName: next.name, supplierGstin: next.gstin || current.supplierGstin })); }} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"><option value="">{bill.supplierName ? `Create: ${bill.supplierName}` : 'Direct Stock / General Supplier'}</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
                <label className="text-xs font-bold text-slate-400">Supplier name<input value={bill.supplierName} onChange={(event) => { setBill((current) => ({ ...current, supplierName: event.target.value })); setSupplierId(''); }} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" placeholder="Optional" /></label>
                <label className="text-xs font-bold text-slate-400">Invoice number<input value={bill.invoiceNumber} onChange={(event) => setBill((current) => ({ ...current, invoiceNumber: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" placeholder="Optional" /></label>
                <label className="text-xs font-bold text-slate-400">Invoice date<input type="date" value={bill.invoiceDate} onChange={(event) => setBill((current) => ({ ...current, invoiceDate: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" /></label>
                <label className="text-xs font-bold text-slate-400">Supplier GSTIN<input value={bill.supplierGstin} onChange={(event) => setBill((current) => ({ ...current, supplierGstin: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" /></label>
                <fieldset><legend className="mb-1.5 text-xs font-bold text-slate-400">Payment mode</legend><div className="flex gap-2">{['Paid', 'Credit'].map((mode) => <button key={mode} type="button" disabled={mode === 'Credit' && !canManageKhata} aria-pressed={paymentMode === mode} onClick={() => setPaymentMode(mode)} className={`rounded-lg border px-4 py-2 text-sm font-bold ${paymentMode === mode ? 'border-brand-sky bg-brand-sky/10 text-brand-sky' : 'border-slate-700 text-slate-400'}`}>{mode === 'Credit' ? 'Credit / Udhaar' : 'Paid'}</button>)}</div></fieldset>
                <label className="text-xs font-bold text-slate-400">Paid amount (optional)<input type="number" min="0" step="0.01" max={totals} value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} placeholder={paymentMode === 'Credit' ? '0.00' : totals.toFixed(2)} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" /></label>
              </div>
              {optionalItemFields.length > 0 && <div className="mt-5 space-y-3">{items.map((item, index) => <fieldset key={index} className="rounded-xl border border-white/10 p-3"><legend className="px-2 text-xs font-bold text-slate-300">Additional details · Medicine {index + 1}</legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{optionalItemFields.map(([key, label]) => <label key={key} className="text-xs font-bold text-slate-400">{label}<input aria-label={`${label}, row ${index + 1}`} type={['freeQty', 'discountPercent', 'gstPercent'].includes(key) ? 'number' : 'text'} min="0" step="any" value={item[key] ?? ''} onChange={(event) => updateItem(index, key, event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-brand-sky focus:outline-none" /></label>)}</div></fieldset>)}</div>}
            </details>
          </section>
        </main>}
        {error && <p role="alert" className="mx-4 mb-3 rounded-lg border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200 sm:mx-6">{error}</p>}
        {tab === 'review' && <footer className="flex flex-col-reverse gap-3 border-t border-white/10 bg-slate-900 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Estimated bill total</p><p className="text-2xl font-black text-white">{money(totals)}</p></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => { setTab(fileName.match(/\.(csv|xlsx|xls|tsv|txt)$/i) ? 'upload' : 'scan'); setItems([]); }} className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-300 hover:bg-white/5">Back</button><button type="button" disabled={busy || !items.length} onClick={confirmStock} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-black text-slate-950 hover:brightness-110 disabled:opacity-50 sm:flex-none">{busy ? <Loader2 className="animate-spin" size={17} /> : <Check size={17} />} {busy ? 'Saving stock…' : 'Confirm & Add to Stock'}</button></div></footer>}
      </div>
    </div>}
    {cameraOpen && <BillCameraCapture onCapture={(file) => { setCameraOpen(false); onFile(file); }} onClose={() => setCameraOpen(false)} />}
  </>;
}
