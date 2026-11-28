import React from 'react';
import { fmt } from './shared';
import { toNumber } from '../../lib/format';

const editValue = (line, field, value, type = 'text') => line._onEdit
  ? <input className="invoice-editable invoice-table-input" type={type} value={value ?? ''} onChange={(event) => line._onEdit(field, event.target.value)} aria-label={`${line.description || 'Item'} ${field}`} />
  : value;

const fullDescription = (line) => (
  <div>
    <div className="font-semibold text-gray-900">{editValue(line, 'description', line.description)}</div>
    {(line.salt || line.manufacturer || line._onEdit) && <details className="invoice-item-details">
      <summary className="no-print text-[9px] cursor-pointer text-gray-500">Item details</summary>
      <div className="grid grid-cols-2 gap-x-1 text-[9px] text-gray-500">
        {line._medical && <span>Composition {editValue(line, 'salt', line.salt)}</span>}<span>Manufacturer {editValue(line, 'manufacturer', line.manufacturer)}</span>
        <span>HSN {editValue(line, 'hsn', line.hsn)}</span><span>Batch {editValue(line, 'batch', line.batch)}</span>
        <span>Expiry {editValue(line, 'expiry', line.expiry)}</span><span>MRP {editValue(line, 'mrp', line.mrp, 'number')}</span>
      </div>
    </details>}
    {(line.batch || line.expiry || line.hsn) && <div className="text-[9px] text-gray-500">{[line.hsn && `HSN ${line.hsn}`, line.batch && `B: ${line.batch}`, line.expiry && `Exp: ${line.expiry}`].filter(Boolean).join(' · ')}</div>}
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
  qty: { label: 'Qty', align: 'center', w: 36, get: (l) => editValue(l, 'qty', l.calc.qty, 'number') },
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
  const filler = Math.max(0, minRows - lines.length);
  const grid = variant === 'grid';
  const cell = grid ? 'border border-gray-300' : 'border-b border-gray-200';
  const headStyle =
    variant === 'filled' || grid
      ? { backgroundColor: accent, color: headText }
      : variant === 'tint'
        ? { backgroundColor: `${accent}12`, color: accent }
        : { color: accent, borderBottom: `2px solid ${accent}` };

  return (
    <table className="w-full border-collapse" style={{ fontSize }}>
      <thead>
        <tr style={headStyle}>
          {lines.some((line) => line._onRemove) && <th className="no-print px-1 py-1" aria-label="Actions" />}
          {cols.map((c) => (
            <th
              key={c.key}
              className={`${grid ? 'border border-gray-300' : ''} px-1.5 py-1.5 font-bold uppercase tracking-wide ${alignClass[c.align]}`}
              style={{ width: c.w, fontSize: fontSize - 1.5 }}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={l.id || i} style={variant === 'striped' && i % 2 ? { backgroundColor: `${accent}08` } : undefined}>
            {lines.some((line) => line._onRemove) && <td className="no-print px-1 py-1 align-top"><button type="button" onClick={l._onRemove} aria-label={`Remove ${l.description || 'invoice item'}`} className="rounded p-1 text-gray-500 hover:bg-red-50 hover:text-red-600">×</button></td>}
            {cols.map((c) => (
              <td key={c.key} className={`${cell} px-1.5 py-1 align-top text-gray-700 ${alignClass[c.align]}`}>
                {c.get(l)}
              </td>
            ))}
          </tr>
        ))}
        {Array.from({ length: filler }).map((_, i) => (
          <tr key={`f-${i}`}>
            {cols.map((c) => (
              <td key={c.key} className={`${cell} px-1.5 py-1`}>&nbsp;</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
