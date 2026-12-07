import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { fmt } from './shared';
import { toNumber } from '../../lib/format';

const BarcodeScanner = lazy(() => import('../BarcodeScanner'));

const editValue = (line, field, value, type = 'text') => line._onEdit
  ? <input className="invoice-editable invoice-table-input min-w-0 w-full text-base" type={type} inputMode={['qty', 'free'].includes(field) ? 'numeric' : ['rate', 'disPercent', 'gstPercent', 'mrp', 'packSize', 'packRate'].includes(field) ? 'decimal' : undefined} autoComplete="off" value={value ?? ''} onChange={(event) => line._onEdit(field, event.target.value)} aria-label={`${line.description || 'Item'} ${field}`} />
  : value;

export function InvoiceItemName({ line }) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const options = useMemo(() => {
    const query = String(line.description || '').trim().toLowerCase();
    if (!query || !line._inventory) return [];
    return line._inventory.filter((entry) => [entry.name, entry.barcode, entry.sku, entry.category]
      .some((value) => String(value || '').toLowerCase().includes(query))).slice(0, 6);
  }, [line.description, line._inventory]);

  const matchedItem = line._inventory?.find((entry) => entry.id === line.inventoryId);
  const batches = matchedItem?.batches || [];

  return (
    <div className="relative min-w-0">
      {line._onEdit ? <input
        className="invoice-editable invoice-table-input min-w-0 w-full text-base font-semibold"
        inputMode="search"
        value={line.description || ''}
        onChange={(event) => { line._onEdit('description', event.target.value); setActiveIndex(0); }}
        onFocus={() => setFocused(true)}
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && options.length) { event.preventDefault(); setActiveIndex((index) => Math.min(index + 1, options.length - 1)); }
          if (event.key === 'ArrowUp' && options.length) { event.preventDefault(); setActiveIndex((index) => Math.max(index - 1, 0)); }
          if (event.key === 'Enter' && focused && options[activeIndex]) { event.preventDefault(); line._onPick?.(options[activeIndex]); setFocused(false); }
          if (event.key === 'Escape') setFocused(false);
        }}
        autoComplete="off"
        aria-label="Product or medicine name"
        aria-expanded={focused && options.length > 0}
        aria-activedescendant={focused && options[activeIndex] ? `invoice-stock-${line.id}-${options[activeIndex].id}` : undefined}
        placeholder="Type item or search stock"
      /> : line.description}
      {focused && options.length > 0 && <ul className="invoice-stock-suggestions no-print" role="listbox" aria-label="Matching stock items">
        {options.map((entry, index) => <li key={entry.id} id={`invoice-stock-${line.id}-${entry.id}`} role="option" aria-selected={index === activeIndex}>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { line._onPick?.(entry); setFocused(false); }}>
            <span className="font-semibold">{entry.name}</span>
            <span>Stock {entry.qty ?? 0} · ₹{fmt(entry.sellingPrice ?? entry.rate)} · MRP ₹{fmt(entry.mrp)}</span>
            <span>{[entry.batchNo && `Batch ${entry.batchNo}`, entry.expiryDate && `Exp ${entry.expiryDate}`].filter(Boolean).join(' · ')}</span>
          </button>
        </li>)}
      </ul>}
      {line._onEdit && <details className="invoice-item-details">
        <summary className="no-print invoice-more">More ⋯</summary>
        <div className="invoice-more-fields no-print">
          <label>Qty {editValue(line, 'qty', line.qty, 'number')}</label>
          <label>Rate {editValue(line, 'rate', line.rate, 'number')}</label>
          <label>Discount % {editValue(line, 'disPercent', line.disPercent, 'number')}</label>
          <label>GST % {editValue(line, 'gstPercent', line.gstPercent, 'number')}</label>
          <label>Free Qty {editValue(line, 'free', line.free, 'number')}</label>
          <label>Unit {editValue(line, 'unit', line.unit)}</label>
          <label>Pack Type {editValue(line, 'packType', line.packType)}</label>
          <label>Pack Size {editValue(line, 'packSize', line.packSize, 'number')}</label>
          <label>Pack Rate {editValue(line, 'packRate', line.packRate, 'number')}</label>
          <label>Batch No {editValue(line, 'batch', line.batch)}</label>
          {batches.length > 1 && <label>Choose batch <select className="invoice-editable min-w-0 w-full" value={line.batch || ''} onChange={(event) => { const batch = batches.find((entry) => entry.batchNo === event.target.value); line._onEdit('batch', event.target.value); if (batch?.expiryDate) line._onEdit('expiry', batch.expiryDate); }} aria-label={`${line.description || 'Item'} batch selector`}>{batches.map((batch) => <option key={batch.batchNo} value={batch.batchNo}>{batch.batchNo} · Qty {batch.qty ?? 0} · {batch.expiryDate || 'No expiry'}</option>)}</select></label>}
          <label>Expiry {editValue(line, 'expiry', line.expiry)}</label>
          <label>HSN {editValue(line, 'hsn', line.hsn)}</label>
          <label>MRP {editValue(line, 'mrp', line.mrp, 'number')}</label>
          {line._medical && <label>Salt / Composition {editValue(line, 'salt', line.salt)}</label>}
          <label>IMEI / Serial {editValue(line, 'serialNumber', line.serialNumber)}</label>
          <label>Size {editValue(line, 'size', line.size)}</label>
          <label>Color {editValue(line, 'color', line.color)}</label>
        </div>
      </details>}
      {(line.batch || line.expiry || line.hsn || line.serialNumber || line.warrantyExpiry) && <div className="text-[9px] text-gray-500">{[line.hsn && `HSN ${line.hsn}`, line.batch && `B: ${line.batch}`, line.expiry && `Exp: ${line.expiry}`, line.serialNumber && `Serial: ${line.serialNumber}`, line.warrantyExpiry && `Warranty until: ${line.warrantyExpiry}`].filter(Boolean).join(' · ')}</div>}
    </div>
  );
}

export function InvoiceItemControls({ line }) {
  if (!line?._onAddItem) return null;
  return <div className="no-print invoice-item-controls">
    <button type="button" onClick={line._onAddItem}><Plus size={14} /> Add Product / Medicine</button>
    <Suspense fallback={<span className="text-xs text-slate-500">Loading scanner…</span>}><BarcodeScanner buttonLabel="Scan Barcode" onScan={line._onBarcodeScan} /></Suspense>
  </div>;
}

const fullDescription = (line) => (
  <div className="min-w-0">
    <InvoiceItemName line={line} />
    {(line.salt || line.manufacturer) && <div className="truncate text-[9px] text-gray-500">{line._medical && line.salt ? `Composition ${line.salt}` : ''}{line.manufacturer ? ` · ${line.manufacturer}` : ''}</div>}
  </div>
);

const COLS = {
  sn: { label: '#', align: 'center', w: 26, get: (l) => l.sn },
  desc: { label: 'Description', align: 'left', get: fullDescription },
  descFull: { label: 'Product', align: 'left', get: fullDescription },
  item: { label: 'Item', align: 'left', get: fullDescription },
  hsn: { label: 'HSN', align: 'center', w: 50, get: (l) => editValue(l, 'hsn', l.hsn) },
  batch: { label: 'Batch', align: 'center', w: 56, get: (l) => editValue(l, 'batch', l.batch) },
  exp: { label: 'Exp', align: 'center', w: 42, get: (l) => editValue(l, 'expiry', l.expiry) },
  pack: { label: 'Pack', align: 'center', w: 42, get: (l) => editValue(l, 'packType', l.packType === 'Loose Tablets' ? 'Loose' : (l.packType || 'Strip')) },
  mrp: { label: 'MRP', align: 'right', w: 50, get: (l) => editValue(l, 'mrp', toNumber(l.mrp) ? l.mrp : '', 'number') },
  qty: { label: 'Qty', align: 'center', w: 36, get: (l) => editValue(l, 'qty', l.qty, 'number') },
  free: { label: 'Free', align: 'center', w: 32, get: (l) => editValue(l, 'free', toNumber(l.free) || '', 'number') },
  unit: { label: 'Unit', align: 'center', w: 36, get: (l) => editValue(l, 'unit', l.unit) },
  rate: { label: 'Rate', align: 'right', w: 56, get: (l) => editValue(l, 'rate', l.rate, 'number') },
  dis: { label: 'Dis%', align: 'center', w: 34, get: (l) => editValue(l, 'disPercent', toNumber(l.disPercent) || '', 'number') },
  gst: { label: 'GST%', align: 'center', w: 36, get: (l) => editValue(l, 'gstPercent', toNumber(l.gstPercent), 'number') },
  taxable: { label: 'Taxable', align: 'right', w: 64, get: (l) => fmt(l.calc.taxable) },
  serial: { label: 'Serial / IMEI', align: 'left', w: 90, get: (l) => editValue(l, 'serialNumber', l.serialNumber) },
  warranty: { label: 'Warranty', align: 'center', w: 60, get: (l) => editValue(l, 'warranty', l.warranty) },
  size: { label: 'Size', align: 'center', w: 44, get: (l) => editValue(l, 'size', l.size) },
  color: { label: 'Color', align: 'left', w: 54, get: (l) => editValue(l, 'color', l.color) },
  amount: { label: 'Amount', align: 'right', w: 70, get: (l) => <span className="font-semibold text-gray-900">{fmt(l.calc.total)}</span> },
};

const alignClass = { left: 'text-left', right: 'text-right', center: 'text-center' };
const optionalColumnFields = { hsn: 'hsn', batch: 'batch', exp: 'expiry', mrp: 'mrp', free: 'free', dis: 'disPercent' };

export default function ItemsTable({ lines, columns, accent = '#1f2937', variant = 'grid', minRows = 0, headText = '#ffffff', fontSize = 10.5 }) {
  const cols = columns
    .filter((column) => {
      const field = optionalColumnFields[column];
      return !field || lines.some((line) => String(line[field] ?? '').trim() !== '');
    })
    .map((c) => ({ key: c, ...COLS[c] }));
  const hasRemove = lines.some((line) => line._onRemove);
  const filler = Math.max(0, minRows - lines.length);
  const hasActions = lines.some((line) => line._onRemove);
  // Proportional widths keep every column inside the paper on any width (58mm
  // thermal to A4) instead of fixed px that overflow and collapse the item column.
  const fixedTotal = cols.reduce((sum, c) => sum + (c.w || 0), 0);
  const flexibleCount = cols.filter((c) => !c.w).length || 1;
  const flexibleWeight = Math.max(110, fixedTotal * 0.75) / flexibleCount;
  const weightTotal = fixedTotal + (cols.some((c) => !c.w) ? flexibleWeight * flexibleCount : 0);
  const widthOf = (c) => `${(((c.w || flexibleWeight) / weightTotal) * 100).toFixed(3)}%`;
  const grid = variant === 'grid';
  const cell = grid ? 'border border-gray-300' : 'border-b border-gray-200';
  const headStyle =
    variant === 'filled' || grid
      ? { backgroundColor: accent, color: headText }
      : variant === 'tint'
        ? { backgroundColor: `${accent}12`, color: accent }
        : { color: accent, borderBottom: `2px solid ${accent}` };

  return (
    <>
      <table className="invoice-items-table w-full table-fixed border-collapse break-words" style={{ fontSize }}>
      <colgroup>
        {cols.map((c) => <col key={c.key} style={{ width: widthOf(c) }} />)}
        {hasActions && <col className="no-print invoice-action-col" />}
      </colgroup>
      <thead>
        <tr style={headStyle}>
          {cols.map((c) => (
            <th
              key={c.key}
              scope="col"
              className={`${grid ? 'border border-gray-300' : ''} px-1 py-1.5 font-bold uppercase tracking-wide ${alignClass[c.align]}`}
              style={{ fontSize: fontSize - 1.5 }}
            >
              {c.label}
            </th>
          ))}
          {hasActions && <th scope="col" className={`no-print invoice-action-cell ${grid ? 'border border-gray-300' : ''} px-0 py-1`}><span className="sr-only">Actions</span></th>}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={l.id || i} className={!String(l.description || '').trim() && !toNumber(l.rate) ? 'invoice-empty-edit-row' : undefined} style={variant === 'striped' && i % 2 ? { backgroundColor: `${accent}08` } : undefined}>
            {cols.map((c) => (
              <td key={c.key} className={`${cell} px-1 py-1 align-top text-gray-700 ${alignClass[c.align]}`}>
                {c.get(l)}
              </td>
            ))}
            {hasActions && <td className={`no-print invoice-action-cell ${cell} px-0 py-1 text-center align-top`}>{l._onRemove && <button type="button" onClick={l._onRemove} aria-label={`Remove ${l.description || 'invoice item'}`} className="rounded px-1 text-base leading-none text-gray-500 hover:bg-red-50 hover:text-red-600">×</button>}</td>}
          </tr>
        ))}
        {Array.from({ length: filler }).map((_, i) => (
          <tr key={`f-${i}`} className="invoice-filler-row">
            {cols.map((c) => (
              <td key={c.key} className={`${cell} px-1 py-1`}>&nbsp;</td>
            ))}
            {hasActions && <td className={`no-print invoice-action-cell ${cell}`} />}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id || i} className={!String(l.description || '').trim() && !toNumber(l.rate) ? 'invoice-empty-edit-row' : undefined} style={variant === 'striped' && i % 2 ? { backgroundColor: `${accent}08` } : undefined}>
              {hasRemove && <td className="no-print w-6 px-0.5 py-1 text-center align-top" style={{ width: 24 }}><button type="button" onClick={l._onRemove} aria-label={`Remove ${l.description || 'invoice item'}`} className="rounded p-0.5 text-gray-500 hover:bg-red-50 hover:text-red-600">×</button></td>}
              {cols.map((c) => (
                <td key={c.key} className={`${cell} min-w-0 px-1 py-1 align-top text-gray-700 ${alignClass[c.align]}`}>
                  {c.get(l)}
                </td>
              ))}
            </tr>
          ))}
          {Array.from({ length: filler }).map((_, i) => (
            <tr key={`f-${i}`} className="invoice-filler-row">
              {hasRemove && <td className="no-print w-6" style={{ width: 24 }} />}
              {cols.map((c) => (
                <td key={c.key} className={`${cell} min-w-0 px-1 py-1`}>&nbsp;</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <InvoiceItemControls line={lines.find((line) => line._onAddItem)} />
    </div>
  );
}
