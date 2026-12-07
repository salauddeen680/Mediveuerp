import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Search } from 'lucide-react';
import { calcLine, emptyItem, normalizeGstRate } from '../../lib/invoice';
import { formatINR, toNumber } from '../../lib/format';
import { isComposing } from '../ui';
const BarcodeScanner = lazy(() => import('../BarcodeScanner'));

export const fromInventory = (inv, retailMode = false) => {
  const fefoBatch = [...(inv.batches || [])].filter((batch) => Number(batch.qty || 0) > 0).sort((a, b) => new Date(a.expiryDate || '9999-12-31') - new Date(b.expiryDate || '9999-12-31'))[0];
  const warrantyValue = String(inv.warranty || '').match(/(\d+)\s*(year|month)/i);
  const warrantyExpiry = warrantyValue ? (() => { const date = new Date(); const count = Number(warrantyValue[1]) * (warrantyValue[2].toLowerCase() === 'year' ? 12 : 1); date.setMonth(date.getMonth() + count); return date.toISOString().slice(0, 10); })() : '';
  return ({
  ...emptyItem(),
  inventoryId: inv.id,
  description: inv.name || '',
  salt: inv.salt || inv.composition || '',
  manufacturer: inv.manufacturer || inv.company || '',
  hsn: inv.hsn || '',
  batch: fefoBatch?.batchNo || (inv.batchNo && inv.batchNo !== 'N/A' ? inv.batchNo : ''),
  expiry: fefoBatch?.expiryDate || (inv.expiryDate ? String(inv.expiryDate).slice(0, 7) : ''),
  packType: inv.packType || (retailMode ? 'Unit' : 'Strip'),
  packSize: inv.unitsPerPack || inv.packSize || '',
  packRate: inv.packRate || inv.sellingPrice || inv.rate || '',
  mrp: inv.mrp || '',
  rate: inv.sellingPrice || inv.rate || '',
  gstPercent: inv.gstPercent ?? 12,
  unit: inv.unit || (retailMode ? 'Unit' : 'PCS'),
  serialNumber: inv.serialNumber || inv.imei || '',
  warranty: inv.warranty || '',
  size: inv.size || '',
  color: inv.color || '',
  schedule: inv.schedule || '',
  batches: inv.batches || [],
  warrantyExpiry,
  });
};

function qrLookupValues(rawValue) {
  const values = [String(rawValue || '').trim()];
  try {
    const parsed = JSON.parse(rawValue);
    ['barcode', 'gtin', 'ean', 'upc', 'code', 'sku', 'productCode', 'medicineId', 'productId', 'id', 'name'].forEach((key) => {
      if (parsed?.[key] != null) values.push(String(parsed[key]).trim());
    });
  } catch {
    try {
      const url = new URL(rawValue);
      ['barcode', 'gtin', 'ean', 'upc', 'code', 'sku', 'productCode', 'medicineId', 'productId', 'id', 'name'].forEach((key) => {
        const value = url.searchParams.get(key);
        if (value) values.push(value.trim());
      });
    } catch {}
  }
  return [...new Set(values.filter(Boolean))];
}

export function ProductSearch({ inventory, barcodeInventory = inventory, onPick, onBarcodeNotFound, canViewPurchaseRateAndProfit, retailMode }) {
  const itemLabel = retailMode ? 'product' : 'medicine';
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const [scanNotice, setScanNotice] = useState('');
  const inputRef = useRef(null);
  const scanHandlerRef = useRef(null);
  const idleScannerRef = useRef({ value: '', lastKeyAt: 0 });
  const lastBarcodeRef = useRef({ code: '', scannedAt: 0 });

  const handleBarcode = (rawValue) => {
    const scannedAt = Date.now();
    const rawCode = String(rawValue || '').trim();
    if (rawCode && lastBarcodeRef.current.code === rawCode && scannedAt - lastBarcodeRef.current.scannedAt < 1200) return;
    lastBarcodeRef.current = { code: rawCode, scannedAt };
    const values = qrLookupValues(rawValue).map((value) => value.trim().toLowerCase());
    const medicine = barcodeInventory.find((item) => [item.barcode, item.sku, item.productCode, item.id]
      .some((value) => value && values.includes(String(value).trim().toLowerCase())));
    if (medicine) {
      setScanNotice('');
      setTerm('');
      onPick(fromInventory(medicine, retailMode));
      inputRef.current?.focus();
      return;
    }
    const missingCode = values[1] || values[0];
    setTerm('');
    setScanNotice(missingCode);
    inputRef.current?.focus();
  };

  scanHandlerRef.current = handleBarcode;

  useEffect(() => {
    const captureKeyboardScanner = (event) => {
      if (event.target === inputRef.current) return;
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
      const now = Date.now();
      const scanner = idleScannerRef.current;
      if (event.key === 'Enter') {
        const value = scanner.value;
        scanner.value = '';
        if (value.length >= 4 && now - scanner.lastKeyAt < 1000) {
          event.preventDefault();
          scanHandlerRef.current?.(value);
        }
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (now - scanner.lastKeyAt > 100) scanner.value = '';
        scanner.value = `${scanner.value}${event.key}`.slice(-128);
        scanner.lastKeyAt = now;
      }
    };
    window.addEventListener('keydown', captureKeyboardScanner);
    return () => window.removeEventListener('keydown', captureKeyboardScanner);
  }, []);

  const results = useMemo(() => {
    const q = term.trim().toLowerCase();
    if (!q) return [];
    return inventory
      .filter((i) => [i.name, i.batchNo, i.hsn, i.barcode, i.sku, i.category].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 8);
  }, [term, inventory]);

  const pick = (inv) => {
    onPick(inv ? fromInventory(inv, retailMode) : { ...emptyItem(), description: term.trim().toUpperCase() });
    setTerm('');
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && !isComposing(e)) {
      e.preventDefault();
      if (!term.trim()) return;
      const codes = qrLookupValues(term).map((value) => value.toLowerCase());
      const exactBarcode = barcodeInventory.find((item) => [item.barcode, item.sku, item.productCode]
        .some((value) => value && codes.includes(String(value).trim().toLowerCase())));
      if (exactBarcode) {
        handleBarcode(term);
        return;
      }
      const exact = inventory.find((i) => [i.id, i.name, i.batchNo].some((value) => codes.includes(String(value || '').trim().toLowerCase())));
      if (exact || results[active]) pick(exact || results[active]);
      else handleBarcode(term);
    }
    if (e.key === 'Escape') { setTerm(''); setScanNotice(''); }
  };

  return (
    <div className="relative">
      <div className="flex items-start gap-2">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="product-search" className="sr-only">Search product or scan barcode</label>
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            id="product-search"
            ref={inputRef}
            value={term}
            onChange={(e) => { setTerm(e.target.value); setActive(0); setScanNotice(''); }}
            onKeyDown={onKeyDown}
            placeholder={`Search ${itemLabel} or scan barcode, press Enter`}
            className="field py-3 pl-10 pr-3 text-base"
            inputMode="search"
            autoComplete="off"
            role="combobox"
            aria-expanded={Boolean(term)}
            aria-activedescendant={results[active] ? `result-${results[active].id}` : undefined}
            aria-controls="product-results"
          />
        </div>
        <Suspense fallback={<span className="text-xs text-slate-500">Loading camera…</span>}><BarcodeScanner buttonLabel="Camera Scan" onScan={handleBarcode} className="shrink-0" /></Suspense>
      </div>
      {scanNotice && (
        <div role="status" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
          <span>Product code not found{scanNotice ? `: ${scanNotice}` : ''}</span>
          {onBarcodeNotFound && <button type="button" onClick={() => { const code = scanNotice; setScanNotice(''); onBarcodeNotFound(code); }} className="rounded-md bg-amber-300 px-3 py-1.5 text-xs font-bold text-ink-950 hover:bg-amber-200">Add New {retailMode ? 'Product' : 'Medicine'} with this Code</button>}
        </div>
      )}
      {term && (
        <ul id="product-results" role="listbox" className="absolute z-30 mt-1 w-full card p-1 shadow-2xl max-h-80 overflow-y-auto bg-ink-850">
          {results.map((inv, idx) => (
            <li key={inv.id} id={`result-${inv.id}`} role="option" aria-selected={idx === active}>
              <button
                onClick={() => pick(inv)}
                className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between gap-3 ${idx === active ? 'bg-white/10' : 'hover:bg-white/5'}`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white truncate">{inv.name}</span>
                  <span className="block text-[11px] text-slate-400">
                    {retailMode ? `${inv.category || inv.unit || 'Product'} · MRP ₹${formatINR(inv.mrp)}` : `Batch ${inv.batchNo || '-'} · Exp ${inv.expiryDate || '-'} · MRP ₹${formatINR(inv.mrp)}`}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  {canViewPurchaseRateAndProfit && <span className="block text-sm font-bold text-brand-green">₹{formatINR(inv.rate)}</span>}
                  <span className={`block text-[11px] ${toNumber(inv.qty) > 10 ? 'text-slate-400' : 'text-amber-400'}`}>Stock {inv.qty ?? 0}</span>
                </span>
              </button>
            </li>
          ))}
          <li>
            <button onClick={() => pick(null)} className="w-full text-left px-3 py-2 rounded-lg text-sm text-brand-sky hover:bg-white/5">
              + Add &quot;{term.trim().toUpperCase()}&quot; as new line
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

const NUM_FIELDS = [
  { key: 'qty', label: 'Qty' },
  { key: 'free', label: 'Free Qty' },
  { key: 'disPercent', label: 'Disc %' },
  { key: 'gstPercent', label: 'GST %' },
];
const GST_PRESETS = [0, 5, 12, 18, 28];

const DETAIL_FIELDS = [
  { key: 'hsn', label: 'HSN' },
  { key: 'batch', label: 'Batch No' },
  { key: 'expiry', label: 'Expiry (MM/YY)', placeholder: 'MM/YY' },
  { key: 'mrp', label: 'MRP (₹)', type: 'number' },
];

function ItemRow({ item, index, onChange, onRemove, retailMode }) {
  const line = calcLine(item);
  const set = (key) => (event) => onChange(index, key, event.target.value);
  const small = 'min-w-0 w-full rounded-md border border-white/10 bg-ink-950 px-2.5 py-2 text-base text-white outline-none focus:border-brand-sky focus:ring-2 focus:ring-brand-sky/20';
  const label = 'mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500';
  const itemLabel = retailMode ? 'Product' : 'Medicine';
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.07] bg-ink-950/50 p-3">
      <div className="flex min-w-0 items-start gap-2">
        <span className="mt-2.5 w-5 shrink-0 text-xs font-bold text-slate-500">{index + 1}</span>
        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <label className="sr-only" htmlFor={`desc-${item.id}`}>{itemLabel} Name</label>
            <input id={`desc-${item.id}`} value={item.description} onChange={set('description')} placeholder={`${itemLabel} name`} autoComplete="off" className={`${small} font-semibold`} />
          </div>
          {!retailMode && <div className="grid min-w-0 grid-cols-2 gap-2">
            <div className="min-w-0">
              <label className={label} htmlFor={`salt-${item.id}`}>Salt / Composition</label>
              <input id={`salt-${item.id}`} value={item.salt || ''} onChange={set('salt')} placeholder="Composition" autoComplete="off" className={small} />
            </div>
            <div className="min-w-0">
              <label className={label} htmlFor={`manufacturer-${item.id}`}>Manufacturer / Company</label>
              <input id={`manufacturer-${item.id}`} value={item.manufacturer || ''} onChange={set('manufacturer')} placeholder="Company" autoComplete="off" className={small} />
            </div>
          </div>}
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="min-w-0">
              <label className={label} htmlFor={`packType-${item.id}`}>{retailMode ? 'Sale unit' : 'Pack Type'}</label>
              <select id={`packType-${item.id}`} value={retailMode ? 'Unit' : item.packType || 'Strip'} onChange={set('packType')} autoComplete="off" className={small}>
                {retailMode ? <><option value="Unit">Unit</option><option value="Pack">Pack</option></> : <><option>Strip</option><option>Loose Tablets</option></>}
              </select>
            </div>
            {item.packType === 'Loose Tablets' ? (
              <>
                <div className="min-w-0">
                  <label className={label} htmlFor={`packSize-${item.id}`}>Tablets / Strip</label>
                  <input id={`packSize-${item.id}`} type="number" min="1" inputMode="numeric" value={item.packSize || ''} onChange={set('packSize')} autoComplete="off" className={small} />
                </div>
                <div className="min-w-0">
                  <label className={label} htmlFor={`packRate-${item.id}`}>Strip Rate (₹)</label>
                  <input id={`packRate-${item.id}`} type="number" min="0" step="0.01" inputMode="decimal" value={item.packRate || ''} onChange={set('packRate')} autoComplete="off" className={small} />
                </div>
                <div className="min-w-0">
                  <label className={label} htmlFor={`rate-${item.id}`}>Rate / Tablet</label>
                  <input id={`rate-${item.id}`} type="number" value={item.rate || ''} readOnly className={`${small} text-slate-400`} />
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <label className={label} htmlFor={`rate-${item.id}`}>{retailMode ? 'Rate / Unit (₹)' : 'Rate / Strip (₹)'}</label>
                <input id={`rate-${item.id}`} type="number" min="0" step="0.01" inputMode="decimal" value={item.rate || ''} onChange={set('rate')} autoComplete="off" className={small} />
              </div>
            )}
            {NUM_FIELDS.map((field) => (
              <div key={field.key} className="min-w-0">
                <label className={label} htmlFor={`${field.key}-${item.id}`}>{field.label}</label>
                <input id={`${field.key}-${item.id}`} type="number" min="0" max={field.key === 'gstPercent' ? 100 : undefined} step={field.key === 'qty' || field.key === 'free' ? '1' : 'any'} inputMode={field.key === 'qty' || field.key === 'free' ? 'numeric' : 'decimal'} autoComplete="off" value={item[field.key] ?? ''} onChange={set(field.key)} className={`${small} text-base`} />
                {field.key === 'gstPercent' && <div className="mt-1 flex flex-wrap gap-1" aria-label="GST presets">
                  {GST_PRESETS.map((rate) => <button key={rate} type="button" onClick={() => onChange(index, 'gstPercent', rate)} className="rounded-md border border-white/10 px-1.5 py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/10" aria-pressed={Number(item.gstPercent) === rate}>{rate}%</button>)}
                  <span className="self-center text-[10px] text-slate-500">Custom 0–100%</span>
                </div>}
              </div>
            ))}
          </div>
          <details className="rounded-lg border border-white/[0.06] px-2.5 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-slate-400">Batch, expiry, HSN & MRP</summary>
            <div className="mt-2 grid min-w-0 grid-cols-2 gap-2">
              {DETAIL_FIELDS.map((field) => (
                <div key={field.key} className="min-w-0">
                  <label htmlFor={`${field.key}-${item.id}`} className={label}>{field.label}</label>
                  <input id={`${field.key}-${item.id}`} type={field.type || 'text'} inputMode={field.type === 'number' ? 'decimal' : undefined} autoComplete="off" value={item[field.key] || ''} onChange={set(field.key)} placeholder={field.placeholder} className={`${small} text-base`} />
                </div>
              ))}
            </div>
          </details>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <button type="button" onClick={() => onRemove(index)} className="rounded-md p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-400" aria-label={`Remove item ${index + 1}`}>
            <Trash2 size={16} />
          </button>
          <div className="mt-auto text-right">
            <div className="text-[10px] uppercase text-slate-500">Amount</div>
            <div className="text-sm font-bold text-white tabular">₹{formatINR(line.total)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ItemsEditor({ items, setItems, inventory, onBarcodeNotFound, canViewPurchaseRateAndProfit = false, storeType = 'pharmacy' }) {
  const retailMode = storeType !== 'pharmacy';
  const onChange = (index, key, value) => {
    setItems((prev) => prev.map((item, i) => {
      if (i !== index) return item;
      if (key === 'disPercent') return { ...item, disPercent: Math.min(100, Math.max(0, toNumber(value))) || '' };
      if (key === 'gstPercent') return { ...item, gstPercent: value === '' ? '' : normalizeGstRate(value) };
      if (key === 'packType') {
        const packRate = toNumber(item.packRate) || toNumber(item.rate);
        if (value === 'Loose Tablets') {
          const size = toNumber(item.packSize);
          return { ...item, packType: value, packRate, rate: size > 0 ? Math.round((packRate / size) * 100) / 100 : '' };
        }
        return { ...item, packType: value, packRate: '', rate: packRate || item.rate };
      }
      if (key === 'rate' && item.packType !== 'Loose Tablets') return { ...item, rate: value, packRate: value };
      if (item.packType === 'Loose Tablets' && ['packSize', 'packRate'].includes(key)) {
        const packSize = key === 'packSize' ? value : item.packSize;
        const packRate = key === 'packRate' ? value : item.packRate;
        const size = toNumber(packSize);
        const unitRate = size > 0 ? Math.round((toNumber(packRate) / size) * 100) / 100 : '';
        return { ...item, [key]: value, rate: unitRate };
      }
      return { ...item, [key]: value };
    }));
  };
  const onRemove = (index) => setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : [emptyItem()]));
  const onPick = (newItem) => {
    setItems((prev) => {
      const existing = newItem.inventoryId && prev.findIndex((p) => p.inventoryId === newItem.inventoryId);
      if (existing !== '' && existing > -1) {
        return prev.map((p, i) => (i === existing ? { ...p, qty: toNumber(p.qty) + 1 } : p));
      }
      const blankIdx = prev.findIndex((p) => !p.description && !toNumber(p.rate));
      if (blankIdx > -1) return prev.map((p, i) => (i === blankIdx ? newItem : p));
      return [...prev, newItem];
    });
  };

  return (
    <div className="space-y-3">
      <ProductSearch inventory={inventory} onPick={onPick} onBarcodeNotFound={onBarcodeNotFound} canViewPurchaseRateAndProfit={canViewPurchaseRateAndProfit} retailMode={retailMode} />
      <div className="space-y-2">
        {items.map((item, idx) => (
          <ItemRow key={item.id} item={item} index={idx} onChange={onChange} onRemove={onRemove} retailMode={retailMode} />
        ))}
      </div>
      <button onClick={() => setItems((p) => [...p, emptyItem()])} className="btn-secondary w-full border-dashed">
        <Plus size={16} /> Add blank row
      </button>
    </div>
  );
}
