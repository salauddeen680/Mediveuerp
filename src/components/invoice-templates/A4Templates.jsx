import React from 'react';
import ItemsTable from './ItemsTable';
import UpiQrCode from './UpiQrCode';
import {
  PAPER, Paper, StoreLines, BuyerBlock, MetaGrid, TotalsBox, GstSlabTable, BankAndTerms,
  Signature, PoweredBy, visibleLines, words, dt, fmt, InlineField, InlineSelect,
} from './shared';
import { DOCUMENT_TYPES } from '../../lib/invoice';
import { toNumber } from '../../lib/format';

const title = (doc) => (
  <InlineSelect
    value={doc?.invoice?.docType}
    options={DOCUMENT_TYPES.map(({ id, label }) => ({ value: id, label }))}
    onChange={doc?.onEdit ? (value) => doc.onEdit('invoice', 'docType', value) : undefined}
    label="Document type"
    className="text-inherit"
  />
);

function Footer({ doc, accent, showSlabs = true }) {
  const totals = doc?.totals || {};
  const options = doc?.options || {};
  const store = doc?.store || {};
  const invoice = doc?.invoice || {};
  const onEdit = doc?.onEdit;

  return (
    <>
      <div className="mt-4 grid grid-cols-[1.4fr_1fr] gap-5">
        <div className="min-w-0 space-y-3">
          <div className="text-[11px]">
            <span className="text-gray-500">Amount in words: </span>
            <span className="font-semibold text-gray-900">{words(totals.grandTotal)}</span>
          </div>
          {showSlabs && <GstSlabTable totals={totals} taxMode={options.taxMode} accent={accent} />}
          {(invoice.notes || onEdit) && (
            <div className="invoice-optional text-[10px] text-gray-700">
              <span className="font-bold">Note: </span>
              <InlineField
                value={invoice.notes}
                onChange={onEdit ? (value) => onEdit('invoice', 'notes', value) : undefined}
                label="Invoice notes"
                optional
                placeholder="Add a note"
              />
            </div>
          )}
        </div>
        <TotalsBox totals={totals} taxMode={options.taxMode} accent={accent} onEdit={onEdit} />
      </div>
      <div className="mt-6 grid grid-cols-2 items-end gap-5">
        <div className="flex min-w-0 items-end gap-3">
          {options.showPaymentDetails !== false && <BankAndTerms store={store} onEdit={onEdit} />}
          {options.showPaymentDetails !== false && (
            <UpiQrCode store={store} amount={totals.grandTotal} invoiceNumber={invoice.invoiceNumber} />
          )}
        </div>
        <Signature store={store} accent={accent} onEdit={onEdit} />
      </div>
      <PoweredBy />
    </>
  );
}

export function ClassicTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-8">
      <div className="border-2 border-gray-800">
        <div className="border-b-2 border-gray-800 py-3 text-center">
          <div className="text-[10px] font-bold tracking-[0.3em] text-gray-500">{title(doc)}</div>
          <div className="text-[24px] font-extrabold uppercase" style={{ color: accent }}>
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Store name"
              optional
              placeholder="Your Store Name"
            />
          </div>
          <StoreLines store={store} center onEdit={doc?.onEdit} />
        </div>
        <div className="grid grid-cols-2 border-b-2 border-gray-800">
          <div className="border-r-2 border-gray-800 p-3">
            <BuyerBlock buyer={buyer} accent={accent} onEdit={doc?.onEdit} />
          </div>
          <div className="p-3">
            <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
          </div>
        </div>
        <ItemsTable
          lines={visibleLines(items)}
          accent={accent}
          variant="grid"
          minRows={10}
          columns={['sn', 'desc', 'hsn', 'batch', 'exp', 'qty', 'rate', 'dis', 'gst', 'amount']}
        />
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function PharmaTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const totals = doc?.totals || {};
  const accent = doc?.options?.accent || '#1f2937';
  const lines = visibleLines(items);
  const itemCount = lines.filter((line) => String(line.description || '').trim() || toNumber(line.rate)).length;

  return (
    <Paper width={PAPER.a4} className="p-7">
      <div className="border border-gray-700">
        <div className="grid grid-cols-[1.3fr_1fr] border-b border-gray-700">
          <div className="border-r border-gray-700 p-3">
            <div className="text-[22px] font-black uppercase leading-tight" style={{ color: accent }}>
              <InlineField
                value={store.storeName}
                onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
                label="Store name"
                optional
                placeholder="Pharma Distributors"
              />
            </div>
            <StoreLines store={store} onEdit={doc?.onEdit} />
          </div>
          <div className="flex flex-col justify-between p-3">
            <div className="py-1 text-center text-[13px] font-extrabold tracking-widest text-white" style={{ backgroundColor: accent }}>
              {title(doc)}
            </div>
            <MetaGrid invoice={invoice} className="mt-2" onEdit={doc?.onEdit} />
          </div>
        </div>
        <div className="border-b border-gray-700 p-3">
          <BuyerBlock buyer={buyer} title="Party Details" accent={accent} onEdit={doc?.onEdit} />
        </div>
        <ItemsTable
          lines={lines}
          accent={accent}
          variant="grid"
          minRows={12}
          fontSize={8.5}
          columns={['sn', 'item', 'pack', 'hsn', 'batch', 'exp', 'qty', 'free', 'mrp', 'rate', 'dis', 'gst', 'amount']}
        />
        <div className="flex justify-between border-t border-gray-700 bg-gray-50 px-3 py-1.5 text-[10px]">
          <span>Total Items: <b>{itemCount}</b></span>
          <span>Total Qty: <b>{totals.totalQty ?? 0}</b></span>
          <span>Taxable: <b>{fmt(totals.taxableValue)}</b></span>
          <span>GST: <b>{fmt(totals.gstTotal)}</b></span>
        </div>
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function ModernTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4}>
      <div className="px-9 py-7 text-white" style={{ background: `linear-gradient(120deg, ${accent} 0%, ${accent}cc 60%, #0f172a 100%)` }}>
        <div className="flex items-start justify-between gap-6">
          <div>
            <div className="text-[26px] font-extrabold leading-tight">
              <InlineField
                value={store.storeName}
                onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
                label="Store name"
                optional
                placeholder="Your Store Name"
              />
            </div>
            <StoreLines store={store} light onEdit={doc?.onEdit} />
          </div>
          <div className="text-right">
            <div className="text-[28px] font-black tracking-tight opacity-95">{title(doc)}</div>
            <div className="text-[12px] opacity-90">#{invoice.invoiceNumber}</div>
            <div className="text-[12px] opacity-90">{dt(invoice.date)}</div>
          </div>
        </div>
      </div>
      <div className="px-9 py-6">
        <div className="mb-5 grid grid-cols-2 gap-6">
          <BuyerBlock buyer={buyer} accent={accent} onEdit={doc?.onEdit} />
          <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
        </div>
        <ItemsTable
          lines={visibleLines(items)}
          accent={accent}
          variant="striped"
          columns={['sn', 'descFull', 'qty', 'rate', 'dis', 'gst', 'amount']}
        />
        <Footer doc={doc} accent={accent} />
      </div>
    </Paper>
  );
}

export function CorporateTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-9">
      <div className="flex items-end justify-between border-b-4 pb-4" style={{ borderColor: accent }}>
        <div>
          <div className="text-[24px] font-extrabold text-gray-900">
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Store name"
              optional
              placeholder="Your Company"
            />
          </div>
          <StoreLines store={store} onEdit={doc?.onEdit} />
        </div>
        <div className="text-right">
          <div className="text-[30px] font-black tracking-tight" style={{ color: accent }}>{title(doc)}</div>
        </div>
      </div>
      <div className="my-5 grid grid-cols-3 gap-4">
        <div className="col-span-2 rounded-md border border-gray-200 bg-gray-50 p-3">
          <BuyerBlock buyer={buyer} accent={accent} onEdit={doc?.onEdit} />
        </div>
        <div className="rounded-md border border-gray-200 p-3">
          <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
        </div>
      </div>
      <ItemsTable
        lines={visibleLines(items)}
        accent={accent}
        variant="filled"
        columns={['sn', 'desc', 'hsn', 'qty', 'unit', 'rate', 'gst', 'taxable', 'amount']}
      />
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function TallyTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const totals = doc?.totals || {};
  const accent = doc?.options?.accent || '#334155';
  const lines = visibleLines(items);
  const itemCount = lines.filter((line) => String(line.description || '').trim() || toNumber(line.rate)).length;

  return (
    <Paper width={PAPER.a4} className="p-7" style={{ fontFamily: 'Georgia, serif' }}>
      <div className="border-2 border-slate-800">
        <div className="border-b-2 border-slate-800 bg-slate-100 p-3 text-center">
          <div className="text-[22px] font-black uppercase tracking-wide text-slate-900">
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Company name"
              optional
              placeholder="Company Name"
            />
          </div>
          <StoreLines store={store} center onEdit={doc?.onEdit} />
          <div className="mt-2 inline-block border-2 border-slate-800 px-6 py-1 text-sm font-black uppercase">
            {title(doc)}
          </div>
        </div>
        <div className="grid grid-cols-2 border-b-2 border-slate-800">
          <div className="border-r-2 border-slate-800 p-3">
            <BuyerBlock buyer={buyer} title="Account Name" accent={accent} onEdit={doc?.onEdit} />
          </div>
          <div className="p-3">
            <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
          </div>
        </div>
        <ItemsTable
          lines={lines}
          accent="#334155"
          variant="grid"
          minRows={14}
          fontSize={9.5}
          columns={['sn', 'desc', 'hsn', 'qty', 'unit', 'rate', 'taxable', 'amount']}
        />
        <div className="flex justify-between border-t-2 border-slate-800 bg-slate-100 px-3 py-2 text-xs font-bold">
          <span>Items: {itemCount}</span>
          <span>Qty: {totals.totalQty ?? 0}</span>
        </div>
      </div>
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function ElectronicsTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-9">
      <div className="rounded-xl bg-slate-950 p-6 text-white">
        <div className="flex items-start justify-between gap-4">
          <div className="text-2xl font-black">
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Store name"
              optional
              placeholder="Electronics Store"
            />
          </div>
          <div className="text-right">
            <div className="text-xl font-bold">{title(doc)}</div>
            <div className="text-xs opacity-80">Device & Warranty Record</div>
          </div>
        </div>
        <StoreLines store={store} light onEdit={doc?.onEdit} />
      </div>
      <div className="my-5 grid grid-cols-2 gap-5">
        <BuyerBlock buyer={buyer} title="Customer / Purchaser" accent={accent} onEdit={doc?.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
      </div>
      <ItemsTable
        lines={visibleLines(items)}
        accent={accent}
        variant="filled"
        columns={['sn', 'desc', 'serial', 'warranty', 'hsn', 'qty', 'rate', 'amount']}
      />
      <div className="mt-2 text-[10px] text-gray-500">
        Keep this invoice for warranty and service claims. Serial numbers and warranty duration are recorded per item.
      </div>
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function GarmentsTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';
  const lines = visibleLines(items);
  const savings = lines.reduce(
    (sum, line) => sum + Math.max(0, (Number(line.mrp) || 0) - (Number(line.rate) || 0)) * Number(line?.calc?.qty || 0),
    0
  );

  return (
    <Paper width={PAPER.a4} className="p-9" style={{ fontFamily: 'Georgia, serif' }}>
      <div className="flex items-center justify-between border-b pb-5" style={{ borderColor: `${accent}55` }}>
        <div>
          <div className="text-3xl font-semibold tracking-wide" style={{ color: accent }}>
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Store name"
              optional
              placeholder="Boutique / Garment Store"
            />
          </div>
          <StoreLines store={store} onEdit={doc?.onEdit} />
        </div>
        <div className="text-right">
          <div className="text-lg font-bold uppercase tracking-wider">{title(doc)}</div>
          <div className="text-xs text-gray-500">Apparel • Footwear • Accessories</div>
        </div>
      </div>
      <div className="my-5 grid grid-cols-2 gap-6">
        <BuyerBlock buyer={buyer} title="Sold To" accent={accent} onEdit={doc?.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
      </div>
      <ItemsTable
        lines={lines}
        accent={accent}
        variant="line"
        fontSize={10.5}
        columns={['sn', 'desc', 'size', 'color', 'qty', 'rate', 'dis', 'amount']}
      />
      {savings > 0 && (
        <div className="mt-3 rounded-lg px-4 py-2 text-right text-sm font-bold" style={{ color: accent, backgroundColor: `${accent}12` }}>
          You saved ₹{fmt(savings)} today
        </div>
      )}
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function ElegantTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-10" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
      <div className="text-center">
        <div className="text-[30px] tracking-wide" style={{ color: accent }}>
          <InlineField
            value={store.storeName}
            onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
            label="Store name"
            optional
            placeholder="Your Store Name"
          />
        </div>
        <div className="mx-auto my-2 h-px w-40" style={{ backgroundColor: accent }} />
        <StoreLines store={store} center onEdit={doc?.onEdit} />
        <div className="mt-4 text-[12px] tracking-[0.4em] text-gray-500">{title(doc)}</div>
      </div>
      <div className="my-6 grid grid-cols-2 gap-8 border-y border-gray-200 py-4">
        <BuyerBlock buyer={buyer} title="Billed To" accent={accent} onEdit={doc?.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
      </div>
      <ItemsTable
        lines={visibleLines(items)}
        accent={accent}
        variant="line"
        columns={['sn', 'descFull', 'qty', 'rate', 'gst', 'amount']}
        fontSize={11}
      />
      <Footer doc={doc} accent={accent} />
    </Paper>
  );
}

export function MinimalTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-12">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[0.25em] text-gray-400">{title(doc)}</div>
          <div className="text-[34px] font-light leading-tight text-gray-900">
            <InlineField
              value={invoice.invoiceNumber}
              onChange={doc?.onEdit ? (value) => doc.onEdit('invoice', 'invoiceNumber', value) : undefined}
              label="Invoice number"
            />
          </div>
          <div className="mt-1 text-[12px] text-gray-500">Issued {dt(invoice.date)}</div>
        </div>
        <div className="max-w-[300px] text-right">
          <div className="text-[16px] font-bold text-gray-900">
            <InlineField
              value={store.storeName}
              onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
              label="Store name"
              optional
              placeholder="Your Store Name"
            />
          </div>
          <StoreLines store={store} onEdit={doc?.onEdit} />
        </div>
      </div>
      <div className="mb-8 mt-10 grid grid-cols-2 gap-8">
        <BuyerBlock buyer={buyer} accent={accent} onEdit={doc?.onEdit} />
        <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
      </div>
      <ItemsTable
        lines={visibleLines(items)}
        accent={accent}
        variant="line"
        columns={['desc', 'qty', 'rate', 'gst', 'amount']}
        fontSize={11}
      />
      <Footer doc={doc} accent={accent} showSlabs={false} />
    </Paper>
  );
}

export function ServiceTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const totals = doc?.totals || {};
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4}>
      <div className="flex">
        <div className="w-3" style={{ backgroundColor: accent }} />
        <div className="flex-1 p-9">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[24px] font-extrabold text-gray-900">
                <InlineField
                  value={store.storeName}
                  onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
                  label="Store name"
                  optional
                  placeholder="Your Business"
                />
              </div>
              <StoreLines store={store} onEdit={doc?.onEdit} />
            </div>
            <div className="rounded-lg px-4 py-3 text-right text-white" style={{ backgroundColor: accent }}>
              <div className="text-[11px] uppercase tracking-widest opacity-90">Amount Due</div>
              <div className="text-[22px] font-black">₹ {fmt(totals.grandTotal)}</div>
            </div>
          </div>
          <div className="mt-6 text-[20px] font-bold" style={{ color: accent }}>{title(doc)}</div>
          <div className="my-4 grid grid-cols-2 gap-6">
            <BuyerBlock buyer={buyer} title="Client" accent={accent} onEdit={doc?.onEdit} />
            <MetaGrid invoice={invoice} onEdit={doc?.onEdit} />
          </div>
          <ItemsTable
            lines={visibleLines(items)}
            accent={accent}
            variant="tint"
            columns={['sn', 'desc', 'hsn', 'qty', 'rate', 'gst', 'amount']}
            fontSize={11}
          />
          <Footer doc={doc} accent={accent} />
        </div>
      </div>
    </Paper>
  );
}

export function ChallanTemplate({ doc }) {
  const store = doc?.store || {};
  const buyer = doc?.buyer || {};
  const invoice = doc?.invoice || {};
  const items = doc?.items || [];
  const totals = doc?.totals || {};
  const accent = doc?.options?.accent || '#1f2937';

  return (
    <Paper width={PAPER.a4} className="p-8">
      <div className="border-2 border-gray-800">
        <div className="flex items-center justify-between border-b-2 border-gray-800 p-4">
          <div>
            <div className="text-[22px] font-extrabold uppercase" style={{ color: accent }}>
              <InlineField
                value={store.storeName}
                onChange={doc?.onEdit ? (value) => doc.onEdit('store', 'storeName', value) : undefined}
                label="Store name"
                optional
                placeholder="Your Store Name"
              />
            </div>
            <StoreLines store={store} onEdit={doc?.onEdit} />
          </div>
          <div className="border-2 px-3 py-1 text-[18px] font-black tracking-widest" style={{ borderColor: accent, color: accent }}>
            {title(doc)}
          </div>
        </div>
        <div className="grid grid-cols-2 border-b-2 border-gray-800">
          <div className="border-r-2 border-gray-800 p-3">
            <BuyerBlock buyer={buyer} title="Deliver To" accent={accent} onEdit={doc?.onEdit} />
          </div>
          <div className="p-3">
            <MetaGrid
              invoice={invoice}
              rows={[
                ['Challan No', invoice.invoiceNumber, 'invoiceNumber'],
                ['Date', dt(invoice.date), 'date', 'date'],
                ['Vehicle / Mode', invoice.paymentMode, 'paymentMode'],
              ]}
              onEdit={doc?.onEdit}
            />
          </div>
        </div>
        <ItemsTable
          lines={visibleLines(items)}
          accent={accent}
          variant="grid"
          minRows={14}
          columns={['sn', 'desc', 'hsn', 'batch', 'exp', 'qty', 'free', 'unit']}
        />
        <div className="flex justify-end gap-8 border-t-2 border-gray-800 px-3 py-2 text-[11px] font-bold">
          <span>Total Qty: {totals.totalQty ?? 0}</span>
        </div>
      </div>
      {(invoice.notes || doc?.onEdit) && (
        <div className="invoice-optional mt-3 text-[11px]">
          <b>Note:</b>{' '}
          <InlineField
            value={invoice.notes}
            onChange={doc?.onEdit ? (value) => doc.onEdit('invoice', 'notes', value) : undefined}
            label="Invoice notes"
            optional
            placeholder="Note"
          />
        </div>
      )}
      <div className="mt-14 grid grid-cols-2 gap-6 text-[11px]">
        <div>
          <div className="inline-block border-t border-gray-400 px-6 pt-1 text-gray-600">{"Receiver's Signature"}</div>
        </div>
        <Signature store={store} accent={accent} onEdit={doc?.onEdit} />
      </div>
      <PoweredBy />
    </Paper>
  );
}
