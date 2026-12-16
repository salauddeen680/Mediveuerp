import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { storeCollection } from '../lib/storeAccess';

const FIELDS = ['name', 'category', 'composition', 'batchNo', 'expiryDate', 'mrp', 'sellingPrice', 'rate', 'qty', 'minStock', 'hsn', 'gstPercent', 'barcode', 'unit', 'size', 'color'];
const LABELS = ['Name', 'Category', 'Salt/Composition', 'Batch', 'Expiry', 'MRP', 'Selling Price', 'Purchase Price', 'Stock', 'Min Stock', 'HSN', 'GST %', 'Barcode', 'Unit', 'Size', 'Color'];
const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const normalize = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

function parseCsvRow(line) {
  const result = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"' && quoted) { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { result.push(value); value = ''; }
    else value += char;
  }
  result.push(value);
  return result;
}

async function* readCsvFile(file) {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) if (line.trim()) yield parseCsvRow(line);
      if (done) break;
    }
    if (pending.trim()) yield parseCsvRow(pending);
  } finally { reader.releaseLock(); }
}

function mapColumns(headers, row) {
  const mapped = {};
  headers.forEach((header, index) => {
    const key = normalize(header);
    const aliases = {
      name: ['name', 'productname', 'medicinename', 'item'], category: ['category', 'section'], composition: ['saltcomposition', 'composition', 'salt'],
      batchNo: ['batch', 'batchno', 'batchnumber'], expiryDate: ['expiry', 'expirydate'], mrp: ['mrp'], sellingPrice: ['sellingprice', 'price', 'rate'],
      rate: ['purchaseprice', 'purchaserate', 'costprice'], qty: ['stock', 'qty', 'quantity'], minStock: ['minstock', 'minimumstock'],
      hsn: ['hsn', 'hsncode'], gstPercent: ['gst', 'gstpercent', 'taxpercent'], barcode: ['barcode', 'ean', 'upc'], unit: ['unit', 'uom'], size: ['size'], color: ['color'],
    };
    const field = FIELDS.find((candidate) => aliases[candidate]?.includes(key));
    if (field) mapped[field] = row[index] ?? '';
  });
  return mapped;
}

function validateRow(record, rowNumber) {
  const errors = [];
  if (!String(record.name || '').trim()) errors.push('Name is required');
  for (const field of ['mrp', 'sellingPrice', 'rate', 'qty', 'minStock', 'gstPercent']) {
    if (String(record[field] ?? '').trim() && !Number.isFinite(Number(record[field]))) errors.push(`${field} must be numeric`);
  }
  if (record.qty !== '' && Number(record.qty) < 0) errors.push('Stock cannot be negative');
  if (record.gstPercent !== '' && (Number(record.gstPercent) < 0 || Number(record.gstPercent) > 100)) errors.push('GST must be between 0 and 100');
  return { ...record, rowNumber, errors };
}

export default function InventoryUpgrades({ storeId, storeType = 'retail', canEdit = false, showToast = () => {}, onAdded = () => {} }) {
  const [tab, setTab] = useState('catalog');
  const [catalog, setCatalog] = useState([]);
  const [category, setCategory] = useState(storeType);
  const [search, setSearch] = useState('');
  const [catalogReady, setCatalogReady] = useState(false);
  const [dbSearch, setDbSearch] = useState('');
  const [dbResults, setDbResults] = useState([]);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState([]);
  const [progress, setProgress] = useState('');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [stockQty, setStockQty] = useState('');
  const [masterMrp, setMasterMrp] = useState('');
  const [masterBatch, setMasterBatch] = useState('');
  const [masterExpiry, setMasterExpiry] = useState('');
  const [selected, setSelected] = useState(null);

  const [busy, setBusy] = useState(false);
  const loadCatalog = async (type) => {
    try {
      const { loadStarterCatalog } = await import('../data/masterCatalog/index.js');
      const items = await loadStarterCatalog(type);
      setCatalog(Array.isArray(items) ? items : []);
    } catch (error) {
      setCatalog([]);
      showToast(error?.message || 'The starter catalog could not be loaded.', 'error');
    } finally {
      setCatalogReady(true);
    }
  };
  const loadDatabase = async () => {
    if (!dbSearch.trim()) return setDbResults([]);
    if (!storeId) { showToast('Select a store before searching the master database.', 'error'); return; }
    try {
      const manager = await import('../utils/masterCatalogDb.js');
      setDbResults(await manager.searchMasterCatalog(storeId, dbSearch, { limit: 60 }) || []);
    } catch (error) {
      setDbResults([]);
      showToast(error?.message || 'The master database could not be searched.', 'error');
    }
  };
  const visibleCatalog = useMemo(() => catalog.filter((item) => [item.name, item.category, item.composition, item.manufacturer].some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()))), [catalog, search]);

  useEffect(() => { if (tab === 'catalog' && !catalogReady) void loadCatalog(category); }, [tab, category, catalogReady]);

  const addToStock = async (item) => {
    if (!storeId) { showToast('Select a store before adding stock.', 'error'); return; }
    if (!canEdit) { showToast('Your role cannot add inventory items.', 'error'); return; }
    if (busy) return;
    const qtyValue = Number(stockQty) || 0;
    if (qtyValue < 0 || [purchaseRate, masterMrp].some((value) => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
      showToast('Rate, MRP, and stock must be valid non-negative numbers.', 'error');
      return;
    }
    setBusy(true);
    const batch = writeBatch(db);
    const ref = doc(collection(storeCollection(storeId, 'inventory')));
    batch.set(ref, {
      ...item, name: item.name, composition: item.composition || '', qty: Number(stockQty) || 0,
      rate: Number(purchaseRate) || 0, sellingPrice: Number(item.sellingPrice || item.mrp || 0),
      mrp: Number(masterMrp || item.mrp || 0), batchNo: masterBatch.trim().toUpperCase(), expiryDate: masterExpiry,
      batches: masterBatch.trim() ? [{ batchNo: masterBatch.trim().toUpperCase(), expiryDate: masterExpiry, qty: Number(stockQty) || 0, mrp: Number(masterMrp || item.mrp || 0), purchasePrice: Number(purchaseRate) || 0 }] : [],
      gstPercent: Number(item.gstPercent ?? 0), storeId,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    try { await batch.commit(); showToast(`${item.name} added to stock.`); setSelected(null); setPurchaseRate(''); setStockQty(''); setMasterMrp(''); setMasterBatch(''); setMasterExpiry(''); onAdded(); }
    catch (error) { showToast(error?.message || 'Catalog item could not be added.', 'error'); }
    finally { setBusy(false); }
  };

  const openFile = async (selectedFile) => {
    setFile(selectedFile);
    setPreview([]);
    setProgress('Reading file…');
    try {
      let records = [];
      if (/\.xlsx?$/i.test(selectedFile.name)) {
        const { read, utils } = await import('xlsx');
        const workbook = read(await selectedFile.arrayBuffer(), { type: 'array' });
        records = utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
      } else if (/\.json$/i.test(selectedFile.name)) {
        const data = JSON.parse(await selectedFile.text());
        records = Array.isArray(data) ? data : Array.isArray(data.products) ? data.products : [];
      } else {
        const rows = [];
        let headers = [];
        for await (const values of readCsvFile(selectedFile)) {
          if (!headers.length) { headers = values; continue; }
          rows.push(mapColumns(headers, values));
        }
        records = rows;
      }
      const normalizedRecords = records.map((record) => {
        if (!record || typeof record !== 'object') return {};
        if (FIELDS.some((field) => field in record)) return record;
        return mapColumns(Object.keys(record), Object.values(record));
      });
      const mapped = normalizedRecords.map((record, index) => validateRow(FIELDS.reduce((output, field) => { output[field] = record[field] ?? ''; return output; }, {}), index + 2));
      if (!mapped.length) { setProgress('No rows were found in this file.'); return; }
      setPreview(mapped);
      setProgress(`${mapped.length.toLocaleString()} rows loaded · ${mapped.filter((row) => !row.errors.length).length.toLocaleString()} ready`);
    } catch (error) { setProgress(error.message || 'The selected file could not be read.'); }
  };

  const importInventory = async () => {
    if (!storeId) { showToast('Select a store before importing inventory.', 'error'); return; }
    if (!canEdit) { showToast('Your role cannot import inventory.', 'error'); return; }
    if (busy) return;
    const validRows = preview.filter((row) => row.errors.length === 0);
    if (!validRows.length) { showToast('There are no valid rows to import.', 'error'); return; }
    setBusy(true);
    try {
      for (let offset = 0; offset < validRows.length; offset += 400) {
        const batch = writeBatch(db);
        validRows.slice(offset, offset + 400).forEach((row) => {
          const ref = doc(collection(storeCollection(storeId, 'inventory')));
          const { rowNumber, errors, ...fields } = row;
          const payload = { ...fields, storeId, qty: Number(row.qty || 0), minStock: Number(row.minStock || 0), mrp: Number(row.mrp || 0), sellingPrice: Number(row.sellingPrice || 0), rate: Number(row.rate || 0), gstPercent: Number(row.gstPercent || 0), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
          batch.set(ref, payload);
        });
        await batch.commit();
        setProgress(`Imported ${Math.min(offset + 400, validRows.length).toLocaleString()} / ${validRows.length.toLocaleString()}`);
      }
      showToast(`${validRows.length} inventory items imported.`);
      onAdded();
    } catch (error) { showToast(error?.message || 'Inventory import stopped. Previously committed batches remain saved.', 'error'); }
    finally { setBusy(false); }
  };

  const importMasterFile = async (selectedFile = file) => {
    if (!selectedFile) return;
    if (!storeId) { showToast('Select a store before importing a master catalog.', 'error'); return; }
    try {
      const { importMasterCatalog } = await import('../utils/masterCatalogDb.js');
      let rows;
      if (/\.csv$/i.test(selectedFile.name)) {
        rows = (async function* () { let headers = []; for await (const values of readCsvFile(selectedFile)) { if (!headers.length) { headers = values; continue; } yield mapColumns(headers, values); } }());
      } else {
        const parsed = JSON.parse(await selectedFile.text());
        rows = parsed[Symbol.asyncIterator] ? parsed : (Array.isArray(parsed) ? parsed : parsed.products || []);
      }
      const result = await importMasterCatalog(storeId, rows, ({ imported, processed }) => setProgress(`Master catalog: ${imported.toLocaleString()} saved · ${processed.toLocaleString()} scanned`));
      setProgress(`Saved ${result.imported.toLocaleString()} master records for this store.`);
    } catch (error) {
      setProgress(error?.message || 'Master catalog import failed.');
      showToast(error?.message || 'Master catalog import failed.', 'error');
    }
  };

  const downloadTemplate = () => {
    const header = LABELS.map(csvCell).join(',');
    const example = FIELDS.map((field) => csvCell(({ name: 'Sample product', category: storeType, unit: 'pcs', gstPercent: '5' })[field] || '')).join(',');
    const blob = new Blob([`\ufeff${header}\n${example}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `mediveu-${storeType}-inventory-template.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <section className="mx-auto mb-6 max-w-7xl rounded-xl border border-slate-700 bg-slate-800 p-4 text-slate-200 shadow-xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold text-white">Master catalog & bulk import</h3><p className="text-xs text-slate-400">Catalog and imported reference data stay scoped to the active store.</p></div><div className="flex gap-2"><button type="button" onClick={() => { setTab('catalog'); setCatalogReady(false); }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === 'catalog' ? 'bg-sky-600 text-white' : 'border border-slate-600'}`}>Browse Master Catalog</button><button type="button" onClick={() => setTab('import')} className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === 'import' ? 'bg-sky-600 text-white' : 'border border-slate-600'}`}>Bulk Import</button></div></div>
    {tab === 'catalog' ? <div className="mt-4 space-y-4"><div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="master-category">Catalog category</label><select id="master-category" value={category} onChange={(event) => { setCategory(event.target.value); setCatalogReady(false); }} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm">{[['pharmacy','Medical / Pharmacy'],['kirana','Kirana / Grocery'],['electronics','Electronics / Mobile'],['garments','Garments / Footwear'],['general','Cosmetics / General / Hardware']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><input aria-label="Search starter catalog" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search starter catalog" className="min-w-48 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm" /></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visibleCatalog.map((item, index) => <article key={`${item.name}-${index}`} className="rounded-lg border border-slate-700 bg-slate-900 p-3"><h4 className="font-semibold text-white">{item.name}</h4><p className="mt-1 text-xs text-slate-400">{[item.composition, item.category, item.packSize, item.unit, item.hsn && `HSN ${item.hsn}`, item.gstPercent != null && `GST ${item.gstPercent}%`].filter(Boolean).join(' · ')}</p>{canEdit && <button type="button" onClick={() => { setSelected(item); setMasterMrp(String(item.mrp || '')); setMasterBatch(''); setMasterExpiry(''); setPurchaseRate(''); setStockQty(''); }} className="mt-3 rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white">+ Add to My Stock</button>}</article>)}</div>
      <div className="flex flex-wrap gap-2 border-t border-slate-700 pt-4"><input aria-label="Search imported master database" value={dbSearch} onChange={(event) => setDbSearch(event.target.value)} placeholder="Search imported master DB" className="min-w-48 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm" /><button type="button" onClick={loadDatabase} className="rounded-lg border border-slate-600 px-3 py-2 text-sm">Search indexed DB</button><label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-600 px-3 py-2 text-sm">Import large CSV / JSON<input type="file" accept=".csv,.json" className="sr-only" onChange={(event) => { const selectedFile = event.target.files?.[0]; if (selectedFile) { setFile(selectedFile); void importMasterFile(selectedFile); } }} /></label></div>{dbResults.length > 0 && <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-700">{dbResults.map((item) => <div key={item.key} className="border-b border-slate-700 p-2 text-sm">{item.name} <span className="text-xs text-slate-500">{item.composition || item.category}</span></div>)}</div>}</div>
    : <div className="mt-4 space-y-4 rounded-lg border border-dashed border-slate-600 p-3" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const droppedFile = event.dataTransfer.files?.[0]; if (droppedFile) void openFile(droppedFile); }}><div className="flex flex-wrap gap-2"><button type="button" onClick={downloadTemplate} className="rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold">Download {storeType} CSV template</button><label className="cursor-pointer rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold">Choose CSV / Excel / JSON<input type="file" accept=".csv,.xlsx,.xls,.json" className="sr-only" onChange={(event) => { const selectedFile = event.target.files?.[0]; if (selectedFile) void openFile(selectedFile); }} /></label><span className="self-center text-xs text-slate-400">{file?.name || 'No file selected'}</span></div>{preview.length > 0 && <><p className="text-sm text-slate-300">{progress}</p><div className="max-h-72 overflow-auto rounded-lg border border-slate-700"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-950"><tr><th className="p-2">Row</th><th className="p-2">Item</th><th className="p-2">MRP</th><th className="p-2">Stock</th><th className="p-2">Validation</th></tr></thead><tbody>{preview.slice(0, 1000).map((row) => <tr key={row.rowNumber} className={row.errors.length ? 'bg-rose-950/40 text-rose-200' : 'border-t border-slate-700'}><td className="p-2">{row.rowNumber}</td><td className="p-2">{row.name || '—'}</td><td className="p-2">{row.mrp}</td><td className="p-2">{row.qty}</td><td className="p-2">{row.errors.join(', ') || 'Ready'}</td></tr>)}</tbody></table></div>{canEdit && <button type="button" onClick={importInventory} disabled={busy || !preview.some((row) => !row.errors.length)} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Importing…' : 'Import valid rows in 400-item batches'}</button>}</>}</div>}
    {progress && tab === 'catalog' && <p role="status" className="mt-3 text-xs text-sky-200">{progress}</p>}
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="catalog-add-title"><div className="w-full max-w-sm space-y-3 rounded-xl border border-slate-600 bg-slate-900 p-5"><h4 id="catalog-add-title" className="font-bold text-white">Add {selected.name}</h4><label className="block text-sm">Purchase rate<input inputMode="decimal" value={purchaseRate} onChange={(event) => setPurchaseRate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2" /></label><label className="block text-sm">MRP<input inputMode="decimal" value={masterMrp} onChange={(event) => setMasterMrp(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2" /></label><label className="block text-sm">Opening stock<input inputMode="decimal" value={stockQty} onChange={(event) => setStockQty(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2" /></label><div className="grid grid-cols-2 gap-3"><label className="block text-sm">Batch<input value={masterBatch} onChange={(event) => setMasterBatch(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2" /></label><label className="block text-sm">Expiry<input type="date" value={masterExpiry} onChange={(event) => setMasterExpiry(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2" /></label></div><div className="flex justify-end gap-2"><button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-slate-600 px-3 py-2">Cancel</button><button type="button" onClick={() => void addToStock(selected)} disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold disabled:opacity-50">{busy ? 'Adding…' : 'Add to stock'}</button></div></div></div>}
  </section>;
}
