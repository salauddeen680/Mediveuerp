import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, PackageSearch, Plus, Search, X } from 'lucide-react';
import { Button } from './ui';

const normalized = (value) => String(value || '').trim().toLowerCase();
const stockStatus = (value) => Number(value) <= 0 ? 'out' : Number(value) <= 5 ? 'low' : 'available';
const dateStatus = (value) => {
  if (!value) return '';
  const expiry = new Date(value);
  if (Number.isNaN(expiry.getTime())) return '';
  const days = Math.ceil((expiry.setHours(23, 59, 59, 999) - Date.now()) / 86_400_000);
  return days < 0 ? 'expired' : days <= 90 ? 'soon' : '';
};
const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function FastProductSearch({ inventory = [], retailMode = false, onAddToBill, onEdit, onQuickStock, canEdit = false, canQuickStock = canEdit, triggerLabel }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [saltFilter, setSaltFilter] = useState('');
  const [stockInputs, setStockInputs] = useState({});
  const inputRef = useRef(null);
  const label = triggerLabel || (retailMode ? 'Search Product / Brand / Barcode' : 'Search Medicine / Salt / Brand');

  useEffect(() => {
    const onKey = (event) => {
      const isSearchShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (event.key === 'F3' || isSearchShortcut) {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === 'Escape' && open) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => inputRef.current?.focus());
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  const results = useMemo(() => {
    const queryText = normalized(term);
    const salt = normalized(saltFilter);
    return inventory.filter((item) => {
      const composition = normalized(item.composition || item.salt);
      if (salt && (composition !== salt || Number(item.qty) <= 0)) return false;
      if (!queryText) return !salt;
      return [item.name, item.composition, item.salt, item.manufacturer, item.brand, item.company, item.category, item.sku, item.barcode, item.productCode, item.batchNo]
        .some((value) => normalized(value).includes(queryText));
    }).slice(0, 60);
  }, [inventory, term, saltFilter]);

  const openSearch = () => { setSaltFilter(''); setTerm(''); setOpen(true); };
  const addToBill = (item) => { onAddToBill?.(item); setOpen(false); setTerm(''); setSaltFilter(''); };

  return <>
    <Button type="button" variant="secondary" onClick={openSearch} aria-label={label} title={`${label} · F3 / Ctrl+K`}>
      <PackageSearch size={16} /> <span className="hidden sm:inline">{label}</span><span className="sm:hidden">Search</span><kbd className="hidden rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-400 md:inline">F3</kbd>
    </Button>
    {open && <div className="fixed inset-0 z-[115] flex items-start justify-center bg-black/70 p-2 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="fast-search-title">
      <section className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-950 text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 p-4">
          <div><h2 id="fast-search-title" className="font-bold">{label}</h2><p className="mt-0.5 text-xs text-slate-400">Search names, salt, brand, category, SKU, barcode, or batch.</p></div>
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10" aria-label="Close product search"><X size={18} /></button>
        </header>
        <div className="border-b border-white/10 p-3 sm:p-4">
          <label htmlFor="fast-product-search" className="sr-only">Search inventory</label>
          <div className="relative"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input id="fast-product-search" ref={inputRef} value={term} onChange={(event) => { setTerm(event.target.value); setSaltFilter(''); }} placeholder={label} autoComplete="off" className="w-full rounded-xl border border-white/10 bg-ink-900 py-3 pl-10 pr-4 text-sm text-white outline-none focus:border-brand-sky" /></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {saltFilter && <div className="mb-3 flex items-center justify-between rounded-lg border border-brand-sky/20 bg-brand-sky/10 px-3 py-2 text-xs text-brand-sky"><span>Same salt: {saltFilter}</span><button type="button" onClick={() => setSaltFilter('')} className="font-semibold underline">Clear</button></div>}
          {!term.trim() && !saltFilter && <p className="py-8 text-center text-sm text-slate-500">Start typing to search your inventory.</p>}
          {!!term.trim() && !results.length && <p className="py-8 text-center text-sm text-slate-400">No matching inventory items.</p>}
          <div className="grid gap-2">
            {results.map((item) => {
              const status = stockStatus(item.qty);
              const expiry = dateStatus(item.expiryDate);
              const composition = item.composition || item.salt || '';
              return <article key={item.id} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-bold text-white">{item.name}</h3>
                    <p className="mt-1 truncate text-xs text-slate-300">{[composition, item.manufacturer || item.brand || item.company, item.category].filter(Boolean).join(' · ') || 'No composition or brand details'}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span className={`rounded-full px-2 py-1 font-semibold ${status === 'available' ? 'bg-emerald-400/10 text-emerald-300' : status === 'low' ? 'bg-amber-400/10 text-amber-200' : 'bg-rose-400/10 text-rose-300'}`}>{status === 'out' ? 'Out of stock' : `${item.qty ?? 0} in stock`}</span>
                      {(item.batchNo || item.expiryDate) && <span className={`inline-flex items-center gap-1 ${expiry === 'expired' ? 'text-rose-300' : expiry === 'soon' ? 'text-amber-200' : ''}`}><CalendarClock size={12} />{item.batchNo ? `Batch ${item.batchNo}` : ''}{item.expiryDate ? `${item.batchNo ? ' · ' : ''}Exp ${item.expiryDate}${expiry === 'expired' ? ' · expired' : expiry === 'soon' ? ' · expiring soon' : ''}` : ''}</span>}
                      <span>MRP {money(item.mrp)} · Rate {money(item.sellingPrice || item.rate)} · GST {Number(item.gstPercent) || 0}%</span>
                    </div>
                  </div>
                  {retailMode === false && composition && <button type="button" onClick={() => { setTerm(''); setSaltFilter(composition); }} className="shrink-0 rounded-lg border border-brand-sky/20 px-2.5 py-1.5 text-[11px] font-semibold text-brand-sky hover:bg-brand-sky/10">Same Salt</button>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {onAddToBill && <Button type="button" size="sm" onClick={() => addToBill(item)}><Plus size={14} /> Add to Bill</Button>}
                  {canEdit && onEdit && <Button type="button" size="sm" variant="secondary" onClick={() => { onEdit(item); setOpen(false); }}>Edit</Button>}
                  {canQuickStock && onQuickStock && <form className="flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); const amount = Math.max(1, Number(stockInputs[item.id]) || 1); onQuickStock(item, amount); setOpen(false); }}>
                    <label className="sr-only" htmlFor={`quick-stock-${item.id}`}>Quantity to add for {item.name}</label><input id={`quick-stock-${item.id}`} type="number" min="1" step="1" inputMode="numeric" value={stockInputs[item.id] ?? '1'} onChange={(event) => setStockInputs((current) => ({ ...current, [item.id]: event.target.value }))} className="w-16 rounded-lg border border-white/10 bg-ink-900 px-2 py-1.5 text-sm text-white" /><Button type="submit" size="sm" variant="secondary">+Stock</Button>
                  </form>}
                </div>
              </article>;
            })}
          </div>
          {results.length === 60 && <p className="mt-3 text-center text-xs text-slate-500">Showing first 60 matches. Refine your search.</p>}
        </div>
        <footer className="flex items-center justify-between border-t border-white/10 px-4 py-3 text-[11px] text-slate-500"><span>{inventory.length} inventory items · live local search</span><button type="button" onClick={() => setOpen(false)} className="font-semibold text-slate-300">Close</button></footer>
      </section>
    </div>}
  </>;
}
