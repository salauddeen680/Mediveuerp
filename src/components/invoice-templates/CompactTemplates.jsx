import React from 'react';
import ItemsTable, { InvoiceItemControls, InvoiceItemName } from './ItemsTable';
import { PAPER, Paper, StoreLines, BuyerBlock, MetaGrid, TotalsBox, Signature, BankAndTerms, visibleLines, words, fmt, InlineField, InlineSelect } from './shared';
import UpiQrCode from './UpiQrCode';
import { DOCUMENT_TYPES } from '../../lib/invoice';
import { toNumber } from '../../lib/format';

export function CompactTemplate({ doc }) {
  const { store, buyer, invoice, items, totals, options } = doc;
  const accent = options.accent || '#1f2937';
  const savings = visibleLines(items).reduce((sum, line) => sum + Math.max(0, toNumber(line.mrp) - toNumber(line.rate)) * line.calc.qty, 0);
  return (
    <Paper width={PAPER.a5} className="p-5">
      <div className="text-center pb-2 border-b-2" style={{ borderColor: accent }}>
        <div className="text-[18px] font-extrabold uppercase" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store" /></div>
        <StoreLines store={store} center onEdit={doc.onEdit} />
      </div>
      <div className="text-center text-[11px] font-bold tracking-widest my-2"><InlineSelect value={invoice.docType} options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined} label="Document type" /></div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <BuyerBlock buyer={buyer} accent={accent} onEdit={doc.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc.onEdit} />
      </div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="grid" fontSize={8.5}
        columns={['sn', 'descFull', 'batch', 'exp', 'mrp', 'qty', 'rate', 'amount']} />
      <div className="grid grid-cols-[1fr_1fr] gap-3 mt-3">
        <div className="text-[10px] text-gray-700">
          <b>In words:</b> {words(totals.grandTotal)}
          {store.upiId && <div className="mt-2 text-[9px] text-gray-500">UPI: {store.upiId}</div>}
        </div>
        <div>
          <TotalsBox totals={totals} taxMode={options.taxMode} accent={accent} onEdit={doc.onEdit} />
          <div className="mt-1 text-right text-[9px] font-bold text-emerald-700">Savings vs. MRP: ₹{fmt(savings)}</div>
        </div>
      </div>
      {options.showPaymentDetails !== false && <div className="mt-3 flex items-start justify-between gap-3 text-[9px]"><BankAndTerms store={store} compact onEdit={doc.onEdit} /><UpiQrCode store={store} amount={totals.grandTotal} invoiceNumber={invoice.invoiceNumber} /></div>}
      <div className="mt-5"><Signature store={store} accent={accent} onEdit={doc.onEdit} /></div>
    </Paper>
  );
}

function ThermalReceipt({ doc, width, fontSize }) {
  const { store, buyer, invoice, items, totals, options } = doc;
  const lines = visibleLines(items);
  const dash = <div className="border-t border-dashed border-gray-500 my-1.5" />;
  const savings = lines.reduce((sum, line) => sum + Math.max(0, toNumber(line.mrp) - toNumber(line.rate)) * line.calc.qty, 0);
  return (
    <Paper width={width} className={`invoice-thermal ${width === PAPER.t58 ? 'invoice-thermal-58' : 'invoice-thermal-80'} px-2 py-3 font-mono`} style={{ fontSize, lineHeight: 1.35 }}>
      <div className="text-center">
        <div className="font-bold uppercase" style={{ fontSize: fontSize + 4 }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store" /></div>
        {(store.address || doc.onEdit) && <div className="whitespace-pre-line invoice-optional"><InlineField value={store.address} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'address', value) : undefined} label="Store address" optional placeholder="Address" /></div>}
        {(store.phone || doc.onEdit) && <div className="invoice-optional">Ph: <InlineField value={store.phone} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'phone', value) : undefined} label="Store phone" optional placeholder="Phone" /></div>}
        {(store.gstin || doc.onEdit) && <div className="invoice-optional">GSTIN: <InlineField value={store.gstin} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'gstin', value) : undefined} label="Store GSTIN" optional placeholder="GSTIN" /></div>}
        {dash}
        <div className="font-bold"><InlineSelect value={invoice.docType} options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined} label="Document type" /></div>
      </div>
      <div className="flex justify-between"><span>No: <InlineField value={invoice.invoiceNumber} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'invoiceNumber', value) : undefined} label="Invoice number" /></span><span><InlineField value={invoice.date} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'date', value) : undefined} label="Invoice date" type="date" /></span></div>
      <div>To: <InlineField value={buyer.name} onChange={doc.onEdit ? (value) => doc.onEdit('buyer', 'name', value) : undefined} label="Customer name" placeholder="Cash" />{(buyer.phone || doc.onEdit) && <span className="invoice-optional"> (<InlineField value={buyer.phone} onChange={doc.onEdit ? (value) => doc.onEdit('buyer', 'phone', value) : undefined} label="Customer phone" optional placeholder="Phone" />)</span>}</div>
      {(buyer.doctorName || doc.onEdit) && <div className="invoice-optional">Doctor: <InlineField value={buyer.doctorName} onChange={doc.onEdit ? (value) => doc.onEdit('buyer', 'doctorName', value) : undefined} label="Doctor name" optional placeholder="Doctor" /></div>}
      {dash}
      <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-8 text-right">Qty</span><span className="w-16 text-right">Amt</span></div>
      {dash}
      {lines.map((l) => (
        <div key={l.id} className={`mb-1 ${!String(l.description || '').trim() && !toNumber(l.rate) ? 'invoice-empty-edit-row' : ''}`}>
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1 font-semibold break-words"><InvoiceItemName line={l} /></div>
            {l._onRemove && <button type="button" className="no-print" onClick={l._onRemove} aria-label={`Remove ${l.description || 'invoice item'}`}>×</button>}
          </div>
          {(l.batch || l.expiry || l.mrp || l.packType) && <div className="text-[9px] text-gray-600 invoice-optional">{l.packType} {l.batch && `B:${l.batch}`} {l.expiry && `Exp:${l.expiry}`} {toNumber(l.mrp) > 0 && `MRP:${fmt(l.mrp)}`}</div>}
          <div className="grid grid-cols-3 gap-1 text-[8px] text-gray-600">
            <span>Unit <InlineField value={l.unit} onChange={l._onEdit ? (value) => l._onEdit('unit', value) : undefined} label="Item unit" /></span>
            <span>Disc % <InlineField value={l.disPercent} onChange={l._onEdit ? (value) => l._onEdit('disPercent', value) : undefined} label="Item discount percent" type="number" /></span>
            <span>GST % <InlineField value={l.gstPercent} onChange={l._onEdit ? (value) => l._onEdit('gstPercent', value) : undefined} label="Item GST percent" type="number" /></span>
          </div>
          <div className="flex text-gray-700">
            <span className="flex-1">Rate <InlineField value={l.rate} onChange={l._onEdit ? (value) => l._onEdit('rate', value) : undefined} label="Item rate" type="number" /></span>
            <span className="w-8 text-right"><InlineField value={l.qty} onChange={l._onEdit ? (value) => l._onEdit('qty', value) : undefined} label="Item quantity" type="number" /></span>
            <span className="w-16 text-right">{fmt(l.calc.total)}</span>
          </div>
        </div>
      ))}
      <InvoiceItemControls line={lines.find((line) => line._onAddItem)} />
      {dash}
      {doc.onEdit && <div className="flex justify-between items-center"><span>Tax Mode</span><InlineSelect value={options.taxMode} options={[{ value: 'intra', label: 'CGST + SGST' }, { value: 'inter', label: 'IGST' }, { value: 'none', label: 'No Tax' }]} onChange={(value) => doc.onEdit('invoice', 'taxMode', value)} label="Tax mode" /></div>}
      <div className="flex justify-between"><span>Taxable</span><span>{fmt(totals.taxableValue)}</span></div>
      {options.taxMode === 'inter' && <div className="flex justify-between"><span>IGST</span><span>{fmt(totals.igst)}</span></div>}
      {options.taxMode === 'intra' && <><div className="flex justify-between"><span>CGST</span><span>{fmt(totals.cgst)}</span></div><div className="flex justify-between"><span>SGST</span><span>{fmt(totals.sgst)}</span></div></>}
      {totals.extraDiscount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{fmt(totals.extraDiscount)}</span></div>}
      {doc.onEdit && <div className="flex justify-between items-center"><span>Extra Discount</span><InlineField value={totals.extraDiscount || ''} onChange={(value) => doc.onEdit('options', 'extraDiscount', value)} label="Extra discount" optional type="number" placeholder="0.00" /></div>}
      {doc.onEdit && <div className="flex justify-between items-center"><span>Delivery / Packing</span><InlineField value={totals.additionalCharge || ''} onChange={(value) => doc.onEdit('options', 'additionalCharge', value)} label="Additional charge" optional type="number" placeholder="0.00" /></div>}
      {Math.abs(totals.roundOff) > 0.001 && <div className="flex justify-between"><span>Round Off</span><span>{fmt(totals.roundOff)}</span></div>}
      {dash}
      <div className="flex justify-between font-bold" style={{ fontSize: fontSize + 3 }}><span>TOTAL</span><span>₹{fmt(totals.grandTotal)}</span></div>
      {doc.onEdit && <div className="flex justify-between items-center"><span>Amount received</span><InlineField value={totals.amountReceived || ''} onChange={(value) => doc.onEdit('options', 'amountReceived', value)} label="Amount received" optional type="number" placeholder="0.00" /></div>}
      {totals.balanceDue > 0 && <div className="flex justify-between font-bold"><span>Balance Due / Udhaar</span><span>{fmt(totals.balanceDue)}</span></div>}
      {savings > 0 && <div className="flex justify-between font-bold"><span>Savings</span><span>₹{fmt(savings)}</span></div>}
      <div className="flex justify-between"><span>Items: {lines.filter((line) => String(line.description || '').trim() || toNumber(line.rate)).length}</span><span>Qty: {totals.totalQty}</span></div>
      {doc.onEdit ? <div>Paid by: <InlineSelect value={invoice.paymentMode} options={['Cash', 'UPI', 'Card', 'Credit'].map((value) => ({ value, label: value }))} onChange={(value) => doc.onEdit('invoice', 'paymentMode', value)} label="Payment mode" /></div> : invoice.paymentMode && <div>Paid by: {invoice.paymentMode}</div>}
      {(invoice.notes || doc.onEdit) && <div className="invoice-optional">Note: <InlineField value={invoice.notes} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'notes', value) : undefined} label="Invoice notes" optional placeholder="Note" /></div>}
      {dash}
      <div className="text-center">
        {options.showPaymentDetails !== false && <UpiQrCode store={store} amount={totals.grandTotal} invoiceNumber={invoice.invoiceNumber} />}
        {options.showPaymentDetails !== false && store.upiId && <div className="font-bold">UPI: {store.upiId}</div>}
        <div className="font-semibold">Thank you! Visit again.</div>
        <div className="text-gray-500" style={{ fontSize: fontSize - 2 }}>Powered by MEDIVEU ERP</div>
      </div>
    </Paper>
  );
}

export const Thermal80Template = ({ doc }) => <ThermalReceipt doc={doc} width={PAPER.t80} fontSize={11} />;
export const Thermal58Template = ({ doc }) => <ThermalReceipt doc={doc} width={PAPER.t58} fontSize={9.5} />;

export function KiranaTemplate({ doc }) {
  const { store, buyer, invoice, items, totals, options } = doc;
  const accent = options.accent || '#168047';
  const lines = visibleLines(items);
  const savings = lines.reduce((sum, line) => sum + Math.max(0, toNumber(line.mrp) - toNumber(line.rate)) * line.calc.qty, 0);
  return (
    <Paper width={PAPER.a5} className="p-5">
      <div className="rounded-xl p-4 text-white" style={{ background: `linear-gradient(135deg, ${accent}, #064e3b)` }}>
        <div className="text-xl font-black"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Market / Supermarket" /></div>
        <StoreLines store={store} light onEdit={doc.onEdit} />
        <div className="mt-3 flex items-center justify-between gap-2"><span className="text-xs font-bold tracking-widest">{<InlineSelect value={invoice.docType} options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined} label="Document type" />}</span><span className="text-xs">#{invoice.invoiceNumber}</span></div>
      </div>
      <div className="my-3 grid grid-cols-2 gap-3"><BuyerBlock buyer={buyer} title="Customer" accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      <ItemsTable lines={lines} accent={accent} variant="striped" fontSize={9} columns={['sn', 'desc', 'unit', 'qty', 'mrp', 'rate', 'amount']} />
      <div className="mt-3 rounded-xl bg-emerald-50 p-3">
        {savings > 0 && <div className="mb-2 text-center text-xs font-bold text-emerald-800">You saved ₹{fmt(savings)} vs MRP</div>}
        <TotalsBox totals={totals} taxMode={options.taxMode} accent={accent} onEdit={doc.onEdit} />
      </div>
      {options.showPaymentDetails !== false && <div className="mt-3 flex justify-between gap-3 text-[9px]"><BankAndTerms store={store} compact onEdit={doc.onEdit} /><UpiQrCode store={store} amount={totals.grandTotal} invoiceNumber={invoice.invoiceNumber} /></div>}
      <div className="mt-3 text-center text-xs font-semibold text-emerald-900">Thank you for shopping with us</div>
    </Paper>
  );
}

export function HalfA5Template({ doc }) {
  const { store, buyer, invoice, items, totals, options } = doc;
  const accent = options.accent || '#1f2937';
  return (
    <Paper width={PAPER.a5} className="p-4">
      <div className="flex items-start justify-between gap-3 border-b-2 pb-3" style={{ borderColor: accent }}>
        <div><div className="text-lg font-extrabold" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store" /></div><StoreLines store={store} onEdit={doc.onEdit} /></div>
        <div className="text-right text-[10px]"><div className="font-bold uppercase">{<InlineSelect value={invoice.docType} options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined} label="Document type" />}</div><div>#{invoice.invoiceNumber}</div><InlineField value={invoice.date} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'date', value) : undefined} label="Invoice date" type="date" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3 my-3"><BuyerBlock buyer={buyer} title="Billed To" accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="grid" fontSize={8.5} columns={['sn', 'desc', 'qty', 'rate', 'dis', 'amount']} />
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent }}><TotalsBox totals={totals} taxMode={options.taxMode} accent={accent} onEdit={doc.onEdit} /></div>
      {options.showPaymentDetails !== false && <div className="mt-2 text-[9px]"><BankAndTerms store={store} compact onEdit={doc.onEdit} /></div>}
      <div className="mt-3 text-center text-[9px] text-gray-500">Printed on half-page stock • MEDIVEU ERP</div>
    </Paper>
  );
}
