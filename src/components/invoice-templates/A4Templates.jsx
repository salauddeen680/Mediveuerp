import React from 'react';
import ItemsTable from './ItemsTable';
import UpiQrCode from './UpiQrCode';
import {
  PAPER, Paper, StoreLines, BuyerBlock, MetaGrid, TotalsBox, GstSlabTable, BankAndTerms,
  Signature, PoweredBy, visibleLines, words, dt, fmt, InlineField, InlineSelect,
} from './shared';
import { DOCUMENT_TYPES } from '../../lib/invoice';
import { toNumber } from '../../lib/format';

const title = (doc) => <InlineSelect value={doc.invoice.docType} options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined} label="Document type" className="text-inherit" />;

function Footer({ doc, accent, showSlabs = true }) {
  const { totals, options, store } = doc;
  const onEdit = doc.onEdit;
  return (
    <>
      <div className="grid grid-cols-[1.4fr_1fr] gap-5 mt-4">
        <div className="space-y-3">
          <div className="text-[11px]">
            <span className="text-gray-500">Amount in words: </span>
            <span className="font-semibold text-gray-900">{words(totals.grandTotal)}</span>
          </div>
          {showSlabs && <GstSlabTable totals={totals} taxMode={options.taxMode} accent={accent} />}
          {(doc.invoice.notes || onEdit) && (
            <div className="text-[10px] text-gray-700 invoice-optional"><span className="font-bold">Note: </span><InlineField value={doc.invoice.notes} onChange={onEdit ? (value) => onEdit('invoice', 'notes', value) : undefined} label="Invoice notes" optional placeholder="Add a note" /></div>
          )}
        </div>
        <TotalsBox totals={totals} taxMode={options.taxMode} accent={accent} onEdit={onEdit} />
      </div>
      <div className="grid grid-cols-2 gap-5 mt-6 items-end">
        <div className="flex min-w-0 items-end gap-3">
          {options.showPaymentDetails !== false && <BankAndTerms store={store} onEdit={onEdit} />}
          {options.showPaymentDetails !== false && <UpiQrCode store={store} amount={totals.grandTotal} invoiceNumber={doc.invoice.invoiceNumber} />}
        </div>
        <Signature store={store} accent={accent} onEdit={onEdit} />
      </div>
      <PoweredBy />
    </>
  );
}

export function ClassicTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-8">
      <div className="border-2 border-gray-800">
        <div className="text-center py-3 border-b-2 border-gray-800">
          <div className="text-[10px] font-bold tracking-[0.3em] text-gray-500">{title(doc)}</div>
          <div className="text-[24px] font-extrabold uppercase" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store Name" /></div>
          <StoreLines store={store} center onEdit={doc.onEdit} />
        </div>
        <div className="grid grid-cols-2 border-b-2 border-gray-800">
          <div className="p-3 border-r-2 border-gray-800"><BuyerBlock buyer={buyer} accent={accent} onEdit={doc.onEdit} /></div>
          <div className="p-3"><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
        </div>
        <ItemsTable lines={visibleLines(items)} accent={accent} variant="grid" minRows={10}
          columns={['sn', 'desc', 'hsn', 'batch', 'exp', 'qty', 'rate', 'dis', 'gst', 'amount']} />
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function PharmaTemplate({ doc }) {
  const { store, buyer, invoice, items, totals } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-7">
      <div className="border border-gray-700">
        <div className="grid grid-cols-[1.3fr_1fr] border-b border-gray-700">
          <div className="p-3 border-r border-gray-700">
            <div className="text-[22px] font-black uppercase leading-tight" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Pharma Distributors" /></div>
            <StoreLines store={store} onEdit={doc.onEdit} />
          </div>
          <div className="p-3 flex flex-col justify-between">
            <div className="text-center text-[13px] font-extrabold tracking-widest py-1 text-white" style={{ backgroundColor: accent }}>{title(doc)}</div>
            <MetaGrid invoice={invoice} className="mt-2" onEdit={doc.onEdit} />
          </div>
        </div>
        <div className="p-3 border-b border-gray-700"><BuyerBlock buyer={buyer} title="Party Details" accent={accent} onEdit={doc.onEdit} /></div>
        <ItemsTable lines={visibleLines(items)} accent={accent} variant="grid" minRows={12} fontSize={8.5}
          columns={['sn', 'item', 'pack', 'hsn', 'batch', 'exp', 'qty', 'free', 'mrp', 'rate', 'dis', 'gst', 'amount']} />
        <div className="flex justify-between text-[10px] px-3 py-1.5 border-t border-gray-700 bg-gray-50">
          <span>Total Items: <b>{visibleLines(items).filter((line) => String(line.description || '').trim() || toNumber(line.rate)).length}</b></span>
          <span>Total Qty: <b>{totals.totalQty}</b></span>
          <span>Taxable: <b>{fmt(totals.taxableValue)}</b></span>
          <span>GST: <b>{fmt(totals.gstTotal)}</b></span>
        </div>
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function ModernTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4}>
      <div className="px-9 py-7 text-white" style={{ background: `linear-gradient(120deg, ${accent} 0%, ${accent}cc 60%, #0f172a 100%)` }}>
        <div className="flex justify-between items-start gap-6">
          <div>
            <div className="text-[26px] font-extrabold leading-tight"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store Name" /></div>
            <StoreLines store={store} light onEdit={doc.onEdit} />
          </div>
          <div className="text-right">
            <div className="text-[28px] font-black tracking-tight opacity-95">{title(doc)}</div>
            <div className="text-[12px] opacity-90">#{invoice.invoiceNumber}</div>
            <div className="text-[12px] opacity-90">{dt(invoice.date)}</div>
          </div>
        </div>
      </div>
      <div className="px-9 py-6">
        <div className="grid grid-cols-2 gap-6 mb-5">
          <BuyerBlock buyer={buyer} accent={accent} onEdit={doc.onEdit} />
          <MetaGrid invoice={invoice} onEdit={doc.onEdit} />
        </div>
        <ItemsTable lines={visibleLines(items)} accent={accent} variant="striped"
          columns={['sn', 'descFull', 'qty', 'rate', 'dis', 'gst', 'amount']} />
        <Footer doc={doc} accent={accent} />
      </div>
    </Paper>
  );
}

export function CorporateTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-9">
      <div className="flex justify-between items-end pb-4 border-b-4" style={{ borderColor: accent }}>
        <div>
          <div className="text-[24px] font-extrabold text-gray-900"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Company" /></div>
          <StoreLines store={store} onEdit={doc.onEdit} />
        </div>
        <div className="text-right"><div className="text-[30px] font-black tracking-tight" style={{ color: accent }}>{title(doc)}</div></div>
      </div>
      <div className="grid grid-cols-3 gap-4 my-5">
        <div className="col-span-2 rounded-md p-3 bg-gray-50 border border-gray-200"><BuyerBlock buyer={buyer} accent={accent} onEdit={doc.onEdit} /></div>
        <div className="rounded-md p-3 border border-gray-200"><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      </div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="filled" columns={['sn', 'desc', 'hsn', 'qty', 'unit', 'rate', 'gst', 'taxable', 'amount']} />
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function TallyTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-7" style={{ fontFamily: 'Georgia, serif' }}>
      <div className="border-2 border-slate-800">
        <div className="bg-slate-100 border-b-2 border-slate-800 p-3 text-center">
          <div className="text-[22px] font-black uppercase tracking-wide text-slate-900"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Company name" optional placeholder="Company Name" /></div>
          <StoreLines store={store} center onEdit={doc.onEdit} />
          <div className="mt-2 inline-block border-2 border-slate-800 px-6 py-1 text-sm font-black uppercase">{title(doc)}</div>
        </div>
        <div className="grid grid-cols-2 border-b-2 border-slate-800">
          <div className="border-r-2 border-slate-800 p-3"><BuyerBlock buyer={buyer} title="Account Name" accent={accent} onEdit={doc.onEdit} /></div>
          <div className="p-3"><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
        </div>
        <ItemsTable lines={visibleLines(items)} accent="#334155" variant="grid" minRows={14} fontSize={9.5} columns={['sn', 'desc', 'hsn', 'qty', 'unit', 'rate', 'taxable', 'amount']} />
        <div className="flex justify-between border-t-2 border-slate-800 bg-slate-100 px-3 py-2 text-xs font-bold"><span>Items: {visibleLines(items).filter((line) => String(line.description || '').trim() || toNumber(line.rate)).length}</span><span>Qty: {doc.totals.totalQty}</span></div>
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function ElectronicsTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-9">
      <div className="rounded-xl bg-slate-950 p-6 text-white">
        <div className="flex items-start justify-between gap-4"><div className="text-2xl font-black"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Electronics Store" /></div><div className="text-right"><div className="text-xl font-bold">{title(doc)}</div><div className="text-xs opacity-80">Device & Warranty Record</div></div></div>
        <StoreLines store={store} light onEdit={doc.onEdit} />
      </div>
      <div className="grid grid-cols-2 gap-5 my-5"><BuyerBlock buyer={buyer} title="Customer / Purchaser" accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="filled" columns={['sn', 'desc', 'serial', 'warranty', 'hsn', 'qty', 'rate', 'amount']} />
      <div className="mt-2 text-[10px] text-gray-500">Keep this invoice for warranty and service claims. Serial numbers and warranty duration are recorded per item.</div>
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function GarmentsTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  const lines = visibleLines(items);
  const savings = lines.reduce((sum, line) => sum + Math.max(0, (Number(line.mrp) || 0) - (Number(line.rate) || 0)) * line.calc.qty, 0);
  return (
    <Paper width={PAPER.a4} className="p-9" style={{ fontFamily: 'Georgia, serif' }}>
      <div className="flex items-center justify-between border-b pb-5" style={{ borderColor: `${accent}55` }}>
        <div><div className="text-3xl font-semibold tracking-wide" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Boutique / Garment Store" /></div><StoreLines store={store} onEdit={doc.onEdit} /></div>
        <div className="text-right"><div className="text-lg font-bold uppercase tracking-wider">{title(doc)}</div><div className="text-xs text-gray-500">Apparel • Footwear • Accessories</div></div>
      </div>
      <div className="grid grid-cols-2 gap-6 my-5"><BuyerBlock buyer={buyer} title="Sold To" accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      <ItemsTable lines={lines} accent={accent} variant="line" fontSize={10.5} columns={['sn', 'desc', 'size', 'color', 'qty', 'rate', 'dis', 'amount']} />
      {savings > 0 && <div className="mt-3 rounded-lg px-4 py-2 text-right text-sm font-bold" style={{ color: accent, backgroundColor: `${accent}12` }}>You saved ₹{fmt(savings)} today</div>}
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function ElegantTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-10" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
      <div className="text-center">
        <div className="text-[30px] tracking-wide" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store Name" /></div>
        <div className="mx-auto my-2 h-px w-40" style={{ backgroundColor: accent }} />
        <StoreLines store={store} center onEdit={doc.onEdit} />
        <div className="mt-4 text-[12px] tracking-[0.4em] text-gray-500">{title(doc)}</div>
      </div>
      <div className="grid grid-cols-2 gap-8 my-6 py-4 border-y border-gray-200">
        <BuyerBlock buyer={buyer} title="Billed To" accent={accent} onEdit={doc.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc.onEdit} />
      </div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="line" columns={['sn', 'descFull', 'qty', 'rate', 'gst', 'amount']} fontSize={11} />
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function MinimalTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-12">
      <div className="flex justify-between items-start">
        <div><div className="text-[11px] uppercase tracking-[0.25em] text-gray-400">{title(doc)}</div><div className="text-[34px] font-light text-gray-900 leading-tight"><InlineField value={invoice.invoiceNumber} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'invoiceNumber', value) : undefined} label="Invoice number" /></div><div className="text-[12px] text-gray-500 mt-1">Issued {dt(invoice.date)}</div></div>
        <div className="text-right max-w-[300px]"><div className="text-[16px] font-bold text-gray-900"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store Name" /></div><StoreLines store={store} onEdit={doc.onEdit} /></div>
      </div>
      <div className="mt-10 mb-8 grid grid-cols-2 gap-8"><BuyerBlock buyer={buyer} accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
      <ItemsTable lines={visibleLines(items)} accent={accent} variant="line" columns={['desc', 'qty', 'rate', 'gst', 'amount']} fontSize={11} />
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function ServiceTemplate({ doc }) {
  const { store, buyer, invoice, items } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4}>
      <div className="flex"><div className="w-3" style={{ backgroundColor: accent }} /><div className="flex-1 p-9">
        <div className="flex justify-between items-start"><div><div className="text-[24px] font-extrabold text-gray-900"><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Business" /></div><StoreLines store={store} onEdit={doc.onEdit} /></div><div className="text-right rounded-lg px-4 py-3 text-white" style={{ backgroundColor: accent }}><div className="text-[11px] uppercase tracking-widest opacity-90">Amount Due</div><div className="text-[22px] font-black">₹ {fmt(doc.totals.grandTotal)}</div></div></div>
        <div className="text-[20px] font-bold mt-6" style={{ color: accent }}>{title(doc)}</div>
        <div className="grid grid-cols-2 gap-6 my-4"><BuyerBlock buyer={buyer} title="Client" accent={accent} onEdit={doc.onEdit} /><MetaGrid invoice={invoice} onEdit={doc.onEdit} /></div>
        <ItemsTable lines={visibleLines(items)} accent={accent} variant="tint" columns={['sn', 'desc', 'hsn', 'qty', 'rate', 'gst', 'amount']} fontSize={11} />
        <Footer doc={doc} accent={accent} />
      </div></div>
    </Paper>
  );
}

export function ChallanTemplate({ doc }) {
  const { store, buyer, invoice, items, totals } = doc;
  const accent = doc.options.accent;
  return (
    <Paper width={PAPER.a4} className="p-8">
      <div className="border-2 border-gray-800">
        <div className="flex justify-between items-center p-4 border-b-2 border-gray-800">
          <div><div className="text-[22px] font-extrabold uppercase" style={{ color: accent }}><InlineField value={store.storeName} onChange={doc.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined} label="Store name" optional placeholder="Your Store Name" /></div><StoreLines store={store} onEdit={doc.onEdit} /></div>
          <div className="text-[18px] font-black tracking-widest border-2 px-3 py-1" style={{ borderColor: accent, color: accent }}>{title(doc)}</div>
        </div>
        <div className="grid grid-cols-2 border-b-2 border-gray-800">
          <div className="p-3 border-r-2 border-gray-800"><BuyerBlock buyer={buyer} title="Deliver To" accent={accent} onEdit={doc.onEdit} /></div>
          <div className="p-3"><MetaGrid invoice={invoice} rows={[[ 'Challan No', invoice.invoiceNumber, 'invoiceNumber'], ['Date', dt(invoice.date), 'date', 'date'], ['Vehicle / Mode', invoice.paymentMode, 'paymentMode']]} onEdit={doc.onEdit} /></div>
        </div>
        <ItemsTable lines={visibleLines(items)} accent={accent} variant="grid" minRows={14} columns={['sn', 'desc', 'hsn', 'batch', 'exp', 'qty', 'free', 'unit']} />
        <div className="flex justify-end gap-8 text-[11px] px-3 py-2 border-t-2 border-gray-800 font-bold"><span>Total Qty: {totals.totalQty}</span></div>
      </div>
      {(invoice.notes || doc.onEdit) && <div className="text-[11px] mt-3 invoice-optional"><b>Note:</b> <InlineField value={invoice.notes} onChange={doc.onEdit ? (value) => doc.onEdit('invoice', 'notes', value) : undefined} label="Invoice notes" optional placeholder="Note" /></div>}
      <div className="grid grid-cols-2 gap-6 mt-14 text-[11px]"><div><div className="border-t border-gray-400 inline-block pt-1 px-6 text-gray-600">{"Receiver's Signature"}</div></div><Signature store={store} accent={accent} onEdit={doc.onEdit} /></div>
      <PoweredBy />
    </Paper>
  );
}
