import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { lockBodyScroll } from './ui';

const fieldText = (item, fields) => fields.map((key) => item?.[key]).filter(Boolean).join(' ').toLowerCase();

export default function GlobalQuickSearch({ data, go }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, [open]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const results = useMemo(() => {
    const needle = term.trim().toLowerCase();
    if (!needle) return [];
    const rows = [
      ...(data.inventory || []).map((item) => ({ type: 'Inventory', label: item.name || 'Unnamed item', detail: [item.category, item.barcode, item.barcodeValue, `Stock ${item.qty ?? item.stock ?? 0}`].filter(Boolean).join(' · '), record: item, destination: 'inventory' })),
      ...(data.customers || []).map((customer) => ({ type: 'Customer · Khata / CRM', label: customer.name || customer.customerName || 'Customer', detail: [customer.phone, customer.mobile, customer.email].filter(Boolean).join(' · '), record: customer, destination: 'khata' })),
      ...(data.bills || []).map((bill) => ({ type: 'Past invoice', label: bill.invoiceDetails?.invoiceNumber || bill.invoiceNumber || `Invoice ${String(bill.id).slice(-8)}`, detail: [bill.buyerDetails?.name, bill.buyerDetails?.phone, bill.status].filter(Boolean).join(' · '), record: bill, destination: 'billing' })),
      ...(data.suppliers || []).map((supplier) => ({ type: 'Supplier', label: supplier.name || supplier.supplierName || 'Supplier', detail: [supplier.phone, supplier.mobile, supplier.email].filter(Boolean).join(' · '), record: supplier, destination: 'suppliers' })),
    ];
    return rows.filter((row) => `${row.type} ${row.label} ${row.detail} ${fieldText(row.record, ['name', 'phone', 'mobile', 'barcode', 'invoiceNumber'])}`.toLowerCase().includes(needle)).slice(0, 12);
  }, [data, term]);

  const close = () => { setOpen(false); setTerm(''); };
  const choose = (result) => {
    go(result.destination, result.destination === 'billing' ? result.record : result.destination === 'inventory' ? { barcode: result.record.barcode || result.record.barcodeValue || '' } : undefined);
    close();
  };

  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky sm:px-3" aria-label="Search this store (Ctrl+K)" title="Search this store · Ctrl+K"><Search size={17} aria-hidden="true" /><span className="hidden lg:inline text-xs">Search</span><kbd className="hidden rounded border border-white/10 px-1 text-[10px] text-slate-500 lg:inline">Ctrl K</kbd></button>
    {open && <div className="fixed inset-0 z-[105] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] sm:p-8 sm:pt-[15vh]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="global-search-heading">
        <h2 id="global-search-heading" className="sr-only">Search this store</h2>
        <div className="flex items-center gap-3 border-b border-white/10 px-4"><Search size={18} className="shrink-0 text-brand-sky" /><input autoFocus value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search inventory, customers, invoices, suppliers" aria-label="Search inventory, customers, invoices and suppliers" className="min-h-14 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500" /><button type="button" onClick={close} aria-label="Close search" className="rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={18} /></button></div>
        <div className="max-h-[55dvh] overflow-y-auto overscroll-contain p-2" aria-live="polite">
          {!term.trim() && <p className="px-3 py-8 text-center text-sm text-slate-500">Start typing to search records in this shop.</p>}
          {term.trim() && !results.length && <p className="px-3 py-8 text-center text-sm text-slate-500">No matching records in this shop.</p>}
          {results.map((result, index) => <button type="button" key={`${result.type}-${result.record.id || index}`} onClick={() => choose(result)} className="flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky">
            <span className="mt-0.5 min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-white">{result.label}</span><span className="mt-1 block truncate text-xs text-slate-400">{result.detail || 'Open record'}</span></span><span className="shrink-0 rounded-full border border-white/10 px-2 py-1 text-[10px] font-semibold text-slate-400">{result.type}</span>
          </button>)}
        </div>
      </section>
    </div>}
  </>;
}
