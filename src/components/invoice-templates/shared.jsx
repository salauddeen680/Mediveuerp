import React from 'react';
import { calcLine, roundCurrency } from '../../lib/invoice';
import { amountInWords, formatDate, formatINR, toNumber } from '../../lib/format';

export const PAPER = { a4: 794, a5: 560, t80: 302, t58: 219 };

export const visibleLines = (items = []) => {
  const editable = items.some((item) => typeof item._onEdit === 'function');
  const lines = items.filter((item) => String(item.description || '').trim() || toNumber(item.rate) || editable);
  return lines.map((item, index) => ({ ...item, sn: index + 1, calc: calcLine(item) }));
};

export const fmt = formatINR;
export const words = amountInWords;
export const dt = (v) => formatDate(v, { day: '2-digit', month: '2-digit', year: 'numeric' });

export function InlineField({ value, onChange, label, type = 'text', inputMode, optional = false, className = '', placeholder = '' }) {
  if (!onChange) return value ?? null;
  return (
    <span className={`invoice-edit-field ${optional ? 'invoice-optional' : ''} ${className}`}>
      <input
        className="invoice-editable text-base"
        type={type}
        inputMode={inputMode || (type === 'tel' ? 'tel' : type === 'number' ? 'decimal' : undefined)}
        autoComplete="off"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        placeholder={placeholder}
      />
    </span>
  );
}

export function InlineSelect({ value, options, onChange, label, className = '' }) {
  if (!onChange) return value || null;
  return <select className={`invoice-editable text-base [&>option]:text-gray-900 ${className}`} autoComplete="off" value={value || ''} onChange={(event) => onChange(event.target.value)} aria-label={label}>{options.map(({ value: optionValue, label: optionLabel }) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select>;
}

export function Paper({ width, children, className = '', style }) {
  return (
    <div className={`invoice-paper ${className}`} style={{ width, minHeight: width >= PAPER.a5 ? Math.round(width * 1.414) : undefined, ...style }}>
      {children}
    </div>
  );
}

export function StoreLines({ store, center = false, light = false, onEdit }) {
  const muted = light ? 'opacity-90' : 'text-gray-600';
  const edit = (key) => onEdit ? (value) => onEdit('store', key, value) : undefined;
  return (
    <div className={`text-[11px] leading-relaxed ${muted} ${center ? 'text-center' : ''}`}>
      {(store.tagline || onEdit) && <div className="invoice-optional italic"><InlineField value={store.tagline} onChange={edit('tagline')} label="Store tagline" optional placeholder="Tagline" /></div>}
      {(store.address || onEdit) && <div className="whitespace-pre-line"><InlineField value={store.address} onChange={edit('address')} label="Store address" optional placeholder="Address" /></div>}
      {(store.phone || store.email || onEdit) && <div><span className="invoice-optional">{store.phone ? 'Ph: ' : ''}<InlineField value={store.phone} onChange={edit('phone')} label="Store phone" optional placeholder="Phone" /></span><span className="invoice-optional">{store.email || onEdit ? (store.phone ? '  |  ' : '') : ''}<InlineField value={store.email} onChange={edit('email')} label="Store email" optional placeholder="Email" /></span></div>}
      {(store.gstin || store.dlNumber || store.fssai || onEdit) && <div className="font-semibold"><span className="invoice-optional">{store.gstin ? 'GSTIN: ' : ''}<InlineField value={store.gstin} onChange={edit('gstin')} label="Store GSTIN" optional placeholder="GSTIN" /></span><span className="invoice-optional">{store.dlNumber ? '  |  D.L. No: ' : ''}<InlineField value={store.dlNumber} onChange={edit('dlNumber')} label="Drug license" optional placeholder="DL No." /></span><span className="invoice-optional">{store.fssai ? '  |  FSSAI: ' : ''}<InlineField value={store.fssai} onChange={edit('fssai')} label="FSSAI license" optional placeholder="FSSAI No." /></span></div>}
    </div>
  );
}

export function BuyerBlock({ buyer, title = 'Bill To', accent, onEdit }) {
  const edit = (key) => onEdit ? (value) => onEdit('buyer', key, value) : undefined;
  return (
    <div className="text-[11px] leading-relaxed">
      <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>{title}</div>
      <div className="text-[13px] font-bold text-gray-900"><InlineField value={buyer.name || 'Cash Customer'} onChange={edit('name')} label="Customer name" /></div>
      {(buyer.address || onEdit) && <div className="text-gray-600 whitespace-pre-line"><InlineField value={buyer.address} onChange={edit('address')} label="Customer address" optional placeholder="Address" /></div>}
      {(buyer.phone || onEdit) && <div className="text-gray-600 invoice-optional">{buyer.phone ? 'Ph: ' : ''}<InlineField value={buyer.phone} onChange={edit('phone')} label="Customer phone" type="tel" inputMode="tel" optional placeholder="Phone" /></div>}
      {(buyer.doctorName || (onEdit && buyer._medical)) && <div className="text-gray-600 invoice-optional">{buyer.doctorName ? 'Doctor: ' : ''}<InlineField value={buyer.doctorName} onChange={edit('doctorName')} label="Doctor name" optional placeholder="Doctor" /></div>}
      {buyer._medical && (buyer.patientAge || buyer.patientGender || onEdit) && <div className="text-gray-600 invoice-optional">{buyer.patientAge || buyer.patientGender ? 'Patient: ' : ''}<InlineField value={buyer.patientAge} onChange={edit('patientAge')} label="Patient age" optional placeholder="Age" />{buyer.patientAge && buyer.patientGender ? ' / ' : ''}<InlineField value={buyer.patientGender} onChange={edit('patientGender')} label="Patient gender" optional placeholder="Gender" /></div>}
      {(buyer.gstin || onEdit) && <div className="text-gray-800 font-semibold invoice-optional">{buyer.gstin ? 'GSTIN: ' : ''}<InlineField value={buyer.gstin} onChange={edit('gstin')} label="Customer GSTIN" optional placeholder="GSTIN" /></div>}
      {(buyer.dlNumber || onEdit) && <div className="text-gray-800 invoice-optional">{buyer.dlNumber ? 'D.L. No: ' : ''}<InlineField value={buyer.dlNumber} onChange={edit('dlNumber')} label="Customer drug license" optional placeholder="D.L. No" /></div>}
      {(buyer.stateName || onEdit) && <div className="text-gray-600 invoice-optional">{buyer.stateName ? 'State: ' : ''}<InlineField value={buyer.stateName} onChange={edit('stateName')} label="Customer state" optional placeholder="State" /></div>}
    </div>
  );
}

export function MetaGrid({ invoice, rows, className = '', onEdit }) {
  const all = rows || [
    ['Invoice No', invoice.invoiceNumber, 'invoiceNumber', 'text'],
    ['Date', dt(invoice.date), 'date', 'date'],
    (invoice.dueDate || onEdit) && ['Due Date', dt(invoice.dueDate), 'dueDate', 'date'],
    (invoice.paymentMode || onEdit) && ['Payment', invoice.paymentMode, 'paymentMode', 'select'],
    (invoice.placeOfSupply || onEdit) && ['Place of Supply', invoice.placeOfSupply, 'placeOfSupply', 'text'],
  ].filter(Boolean);
  const keys = { 'Invoice No': 'invoiceNumber', 'Challan No': 'invoiceNumber', Date: 'date' };
  return (
    <div className={`text-[11px] grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 ${className}`}>
      {all.map(([k, v, field, type]) => {
        const key = field || keys[k];
        const current = key ? invoice[key] : v;
        return <React.Fragment key={k}>
          <span className="text-gray-500">{k}</span>
          <span className="font-semibold text-gray-900 text-right">{key && onEdit
            ? type === 'select'
              ? <InlineSelect value={current} options={['Cash', 'UPI', 'Card', 'Credit'].map((value) => ({ value, label: value }))} onChange={(value) => onEdit('invoice', key, value)} label={k} />
              : <InlineField value={current} onChange={(value) => onEdit('invoice', key, value)} label={k} type={type || (key === 'date' || key === 'dueDate' ? 'date' : 'text')} />
            : v || '-'}</span>
        </React.Fragment>;
      })}
    </div>
  );
}

export function TaxRows({ totals, taxMode }) {
  if (taxMode === 'none') return null;
  return taxMode === 'inter' ? (
    <Row label="IGST" value={totals.igst} />
  ) : (
    <>
      <Row label="CGST" value={totals.cgst} />
      <Row label="SGST" value={totals.sgst} />
    </>
  );
}

export function Row({ label, value, bold = false, className = '' }) {
  return (
    <div className={`flex justify-between gap-4 py-0.5 ${bold ? 'font-bold text-gray-900' : 'text-gray-700'} ${className}`}>
      <span>{label}</span>
      <span>{typeof value === 'number' ? fmt(value) : value}</span>
    </div>
  );
}

export function TotalsBox({ totals, taxMode, accent, className = '', onEdit }) {
  return (
    <div className={`text-[11px] ${className}`}>
      {onEdit && <div className="flex justify-between gap-3 items-center invoice-optional"><span>Tax Mode</span><InlineSelect value={taxMode} options={[{ value: 'intra', label: 'CGST + SGST' }, { value: 'inter', label: 'IGST' }, { value: 'none', label: 'No Tax' }]} onChange={(value) => onEdit('invoice', 'taxMode', value)} label="Tax mode" className="max-w-36" /></div>}
      {onEdit && <div className="flex justify-between gap-3 items-center invoice-optional"><span>Extra Discount</span><InlineField value={totals.extraDiscount || ''} onChange={(value) => onEdit('options', 'extraDiscount', value)} label="Extra discount" type="number" placeholder="0.00" /></div>}
      {onEdit && <div className="flex justify-between gap-3 items-center invoice-optional"><span>Delivery / Packing</span><InlineField value={totals.additionalCharge || ''} onChange={(value) => onEdit('options', 'additionalCharge', value)} label="Additional charge" type="number" placeholder="0.00" /></div>}
      {onEdit && <div className="flex justify-between gap-3 items-center invoice-optional"><span>Amount Received</span><InlineField value={totals.amountReceived || ''} onChange={(value) => onEdit('options', 'amountReceived', value)} label="Amount received" type="number" placeholder="0.00" /></div>}
      <Row label="Sub Total" value={totals.gross} />
      {totals.discount > 0 && <Row label="Discount" value={-totals.discount} />}
      <Row label="Taxable Value" value={totals.taxableValue} />
      <TaxRows totals={totals} taxMode={taxMode} />
      {!onEdit && totals.extraDiscount > 0 && <Row label="Extra Discount" value={-totals.extraDiscount} />}
      {!onEdit && totals.additionalCharge > 0 && <Row label="Delivery / Packing Charges" value={totals.additionalCharge} />}
      {Math.abs(totals.roundOff) > 0.001 && <Row label="Round Off" value={totals.roundOff} />}
      <div className="flex justify-between gap-4 mt-1.5 pt-1.5 border-t-2 text-[14px] font-extrabold" style={{ borderColor: accent, color: accent }}>
        <span>Grand Total</span>
        <span>₹ {fmt(totals.grandTotal)}</span>
      </div>
      {!onEdit && totals.amountReceived > 0 && <Row label="Amount Received" value={totals.amountReceived} />}
      {totals.balanceDue > 0 && <Row label="Balance Due / Udhaar" value={totals.balanceDue} bold />}
    </div>
  );
}

export function GstSlabTable({ totals, taxMode, accent }) {
  if (taxMode === 'none' || !totals.slabs.length) return null;
  const inter = taxMode === 'inter';
  return (
    <table className="w-full text-[10px] border-collapse">
      <thead>
        <tr style={{ backgroundColor: `${accent}14` }}>
          <th className="border border-gray-300 px-1.5 py-1 text-left">GST %</th>
          <th className="border border-gray-300 px-1.5 py-1 text-right">Taxable</th>
          {inter ? (
            <th className="border border-gray-300 px-1.5 py-1 text-right">IGST</th>
          ) : (
            <>
              <th className="border border-gray-300 px-1.5 py-1 text-right">CGST</th>
              <th className="border border-gray-300 px-1.5 py-1 text-right">SGST</th>
            </>
          )}
          <th className="border border-gray-300 px-1.5 py-1 text-right">Total Tax</th>
        </tr>
      </thead>
      <tbody>
        {totals.slabs.map((s) => {
          const cgst = roundCurrency(s.gst / 2);
          const sgst = roundCurrency(s.gst - cgst);
          return <tr key={s.rate}>
            <td className="border border-gray-300 px-1.5 py-0.5">{s.rate}%</td>
            <td className="border border-gray-300 px-1.5 py-0.5 text-right">{fmt(s.taxable)}</td>
            {inter ? (
              <td className="border border-gray-300 px-1.5 py-0.5 text-right">{fmt(s.gst)}</td>
            ) : (
              <>
                <td className="border border-gray-300 px-1.5 py-0.5 text-right">{fmt(cgst)}</td>
                <td className="border border-gray-300 px-1.5 py-0.5 text-right">{fmt(sgst)}</td>
              </>
            )}
            <td className="border border-gray-300 px-1.5 py-0.5 text-right">{fmt(s.gst)}</td>
          </tr>;
        })}
      </tbody>
    </table>
  );
}

export function BankAndTerms({ store, compact = false, onEdit }) {
  const edit = (key) => onEdit ? (value) => onEdit('store', key, value) : undefined;
  const hasBankData = store.bankName || store.accountNo || store.ifsc || store.upiId;
  const hasBank = hasBankData || onEdit;
  return (
    <div className={`text-[10px] leading-relaxed text-gray-700 ${compact ? 'space-y-1' : 'space-y-2'}`}>
      {hasBank && (
        <div className="invoice-bank-details" data-has-bank={hasBankData ? 'true' : 'false'}>
          <div className="font-bold text-gray-900 uppercase tracking-wide">Bank Details</div>
          {(store.bankName || onEdit) && <div className="invoice-optional">Bank: <InlineField value={store.bankName} onChange={edit('bankName')} label="Bank name" optional placeholder="Bank name" /></div>}
          {(store.accountNo || onEdit) && <div className="invoice-optional">A/c No: <InlineField value={store.accountNo} onChange={edit('accountNo')} label="Account number" optional placeholder="Account number" /></div>}
          {(store.ifsc || onEdit) && <div className="invoice-optional">IFSC: <InlineField value={store.ifsc} onChange={edit('ifsc')} label="IFSC code" optional placeholder="IFSC" /></div>}
          {(store.upiId || onEdit) && <div className="invoice-optional">UPI: <InlineField value={store.upiId} onChange={edit('upiId')} label="UPI ID" optional placeholder="UPI ID" /></div>}
          {(store.upiPayeeName || onEdit) && <div className="invoice-optional">Payee: <InlineField value={store.upiPayeeName} onChange={edit('upiPayeeName')} label="UPI payee name" optional placeholder="Payee name" /></div>}
        </div>
      )}
      {(store.terms || onEdit) && (
        <div className="invoice-optional">
          <div className="font-bold text-gray-900 uppercase tracking-wide">Terms & Conditions</div>
          <div className="whitespace-pre-line"><InlineField value={store.terms} onChange={edit('terms')} label="Terms and conditions" optional placeholder="Terms" /></div>
        </div>
      )}
    </div>
  );
}

export function Signature({ store, accent, onEdit }) {
  return (
    <div className="text-[11px] text-right">
      <div className="font-bold" style={{ color: accent }}>For {store.storeName || 'Your Store'}</div>
      {store.authorizedSignature ? <img src={store.authorizedSignature} alt={`${store.storeName || 'Shop'} authorized signatory`} className="ml-auto mt-2 h-12 max-w-36 object-contain object-right" /> : <div className="h-12" />}
      <div className="border-t border-gray-400 inline-block pt-1 px-6 text-gray-600 invoice-optional"><InlineField value={store.authorizedSignatory} onChange={onEdit ? (value) => onEdit('store', 'authorizedSignatory', value) : undefined} label="Authorized signatory" optional placeholder="Authorised Signatory" /></div>
    </div>
  );
}

export function PoweredBy() {
  return <div className="text-center text-[9px] text-gray-400 mt-3">Generated with MEDIVEU ERP</div>;
}
