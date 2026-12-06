import { useEffect, useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Printer, X } from 'lucide-react';
import { lockBodyScroll } from './ui';

export default function BarcodeLabels({ items, onClose }) {
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [counts, setCounts] = useState({});
  const selectedItems = useMemo(() => items.filter((item) => selectedIds.has(item.id)), [items, selectedIds]);

  useEffect(() => {
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, []);

  useEffect(() => {
    document.querySelectorAll('[data-code128]').forEach((svg) => {
      const value = svg.getAttribute('data-code128');
      if (!value) return;
      try {
        JsBarcode(svg, value, { format: 'CODE128', displayValue: true, height: 34, margin: 1, fontSize: 9, width: 1.5, background: '#ffffff', lineColor: '#000000' });
      } catch {
        svg.setAttribute('aria-label', 'Barcode value is not supported');
      }
    });
  }, [selectedItems, counts]);

  const labels = selectedItems.flatMap((item) => Array.from({ length: Math.max(1, Math.min(100, Number(counts[item.id] || 1))) }, (_, index) => ({ item, index })));

  return (
    <div className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-black/80 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] sm:p-6" role="dialog" aria-modal="true" aria-labelledby="barcode-label-title">
      <section className="mx-auto max-h-[88dvh] max-w-5xl overflow-y-auto overscroll-contain rounded-2xl border border-slate-600 bg-slate-900 p-4 text-white shadow-2xl sm:p-6">
        <header className="mb-4 flex items-start justify-between gap-4 print:hidden">
          <div><h2 id="barcode-label-title" className="text-xl font-black">Printable barcode labels</h2><p className="mt-1 text-sm text-slate-300">Choose products and label counts. SKU or inventory ID is used when a barcode is not set.</p></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Close barcode labels"><X size={20} /></button>
        </header>
        <div className="max-h-[38vh] overflow-y-auto rounded-xl border border-slate-700 print:hidden">
          {items.map((item) => {
            const checked = selectedIds.has(item.id);
            return <div key={item.id} className="flex flex-wrap items-center gap-3 border-b border-slate-800 p-3 last:border-0">
              <label className="flex min-w-0 flex-1 items-center gap-3"><input type="checkbox" checked={checked} onChange={(event) => setSelectedIds((previous) => { const next = new Set(previous); event.target.checked ? next.add(item.id) : next.delete(item.id); return next; })} /><span className="truncate font-semibold">{item.name}</span><span className="text-xs text-slate-400">{item.sku || item.barcode || item.id}</span></label>
              {checked && <label className="flex items-center gap-2 text-xs text-slate-300">Labels<input aria-label={`Label count for ${item.name}`} type="number" min="1" max="100" value={counts[item.id] || 1} onChange={(event) => setCounts((previous) => ({ ...previous, [item.id]: Math.max(1, Math.min(100, Number(event.target.value) || 1)) }))} className="w-20 rounded border border-slate-600 bg-slate-800 px-2 py-1 text-white" /></label>}
            </div>;
          })}
        </div>
        <div id="barcode-print-sheet" className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(55mm,1fr))] gap-2">
          {labels.map(({ item, index }) => <article key={`${item.id}-${index}`} className="barcode-label flex min-h-[30mm] flex-col items-center justify-center overflow-hidden border border-slate-700 bg-white px-2 py-1 text-center text-black">
            <p className="max-w-full truncate text-[9pt] font-bold">{item.name}</p>
            <svg data-code128={String(item.barcode || item.sku || item.id).replace(/[^\x20-\x7E]/g, '')} role="img" aria-label={`Code 128 barcode for ${item.name}`} className="max-h-[15mm] max-w-full" />
            <p className="text-[8pt]">MRP ₹{Number(item.mrp || item.sellingPrice || item.rate || 0).toFixed(2)} · Price ₹{Number(item.sellingPrice || item.rate || 0).toFixed(2)}</p>
          </article>)}
          {labels.length === 0 && <p className="p-8 text-center text-sm text-slate-400 print:hidden">Select at least one item to preview labels.</p>}
        </div>
        <footer className="mt-4 flex justify-end print:hidden"><button type="button" disabled={!labels.length} onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 font-bold text-white disabled:opacity-50"><Printer size={16} /> Print labels</button></footer>
      </section>
      <style>{`@media print { @page { size: A4; margin: 8mm; } body * { visibility: hidden !important; } #barcode-print-sheet, #barcode-print-sheet * { visibility: visible !important; } #barcode-print-sheet { position: absolute; inset: 0; width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; } .barcode-label { break-inside: avoid; border: 0; color: #000 !important; min-height: 30mm; } }`}</style>
    </div>
  );
}
