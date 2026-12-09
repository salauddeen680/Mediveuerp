import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { auth } from '../../firebase';
import { getApiUrl } from '../../lib/api';
import { compressImage } from '../../lib/imageScan';
import { normalizeFullBillScan } from '../../lib/fullBillScan';

const blankScan = () => ({ partyName: '', partyPhone: '', partyGstin: '', partyAddress: '', invoiceDate: '', items: [] });

export default function FullBillScanner({ onFill, onClose, showToast }) {
  const cameraInput = useRef(null);
  const galleryInput = useRef(null);
  const [scan, setScan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onEscape = (event) => { if (event.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [onClose]);

  const scanFile = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const compressed = await compressImage(file);
      const fileData = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read that photo. Choose another image.'));
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.readAsDataURL(compressed);
      });
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in again before scanning a bill.');
      const response = await fetch(getApiUrl('/api/parse-purchase-bill'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'scan_full_bill', fileData, mimeType: 'image/jpeg', fileName: file.name }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Bill scan failed. Try a clearer image.');
      const normalized = normalizeFullBillScan(payload);
      if (!normalized.items.length) throw new Error('No line items were recognized. Try a closer, well-lit photo.');
      setScan(normalized);
    } catch (scanError) {
      setError(scanError?.message || 'Could not scan this bill. Try another photo.');
      showToast?.(scanError?.message || 'Could not scan this bill.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateParty = (key, value) => setScan((current) => ({ ...current, [key]: value }));
  const updateItem = (index, key, value) => setScan((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index
      ? { ...item, [key]: value }
      : item),
  }));

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-2 sm:p-5" role="dialog" aria-modal="true" aria-labelledby="full-bill-scan-title">
      <section className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        <header className="flex items-center justify-between gap-3 border-b border-white/10 p-4">
          <div>
            <h2 id="full-bill-scan-title" className="text-base font-bold text-white">Scan Full Bill</h2>
            <p className="mt-1 text-xs text-slate-400">Photograph a printed or handwritten bill, then review every extracted field.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close bill scanner" className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><X size={18} /></button>
        </header>
        {!scan ? (
          <div className="space-y-4 overflow-y-auto p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => cameraInput.current?.click()} disabled={busy} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 px-4 font-semibold text-sky-100 disabled:opacity-60">
                <Camera size={18} /> {busy ? 'Reading bill…' : 'Take bill photo'}
              </button>
              <button type="button" onClick={() => galleryInput.current?.click()} disabled={busy} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 font-semibold text-slate-100 disabled:opacity-60">
                <ImagePlus size={18} /> Choose from gallery
              </button>
            </div>
            <input ref={cameraInput} className="sr-only" type="file" accept="image/*" capture="environment" onChange={(event) => { void scanFile(event.target.files?.[0]); event.target.value = ''; }} />
            <input ref={galleryInput} className="sr-only" type="file" accept="image/*" onChange={(event) => { void scanFile(event.target.files?.[0]); event.target.value = ''; }} />
            <p className="text-xs leading-relaxed text-slate-400">The camera option uses the device camera picker; gallery upload is available if camera permission is unavailable. Review the extracted details before adding them to an invoice.</p>
            {error && <p role="alert" className="rounded-lg border border-amber-300/20 bg-amber-300/10 p-3 text-sm text-amber-100">{error}</p>}
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ['partyName', 'Party name'], ['partyPhone', 'Phone'], ['partyGstin', 'GSTIN'], ['invoiceDate', 'Invoice date'],
                ].map(([key, label]) => (
                  <label key={key} className="grid gap-1 text-xs text-slate-400">
                    {label}
                    <input type={key === 'invoiceDate' ? 'date' : 'text'} value={scan[key] ?? ''} onChange={(event) => updateParty(key, event.target.value)} className="field" />
                  </label>
                ))}
                <label className="grid gap-1 text-xs text-slate-400 sm:col-span-2">
                  Address
                  <textarea value={scan.partyAddress ?? ''} onChange={(event) => updateParty('partyAddress', event.target.value)} className="field min-h-20" />
                </label>
              </div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold text-white">Items ({scan.items.length})</h3>
                <button
                  type="button"
                  onClick={() => setScan((current) => ({
                    ...current,
                    items: [...current.items, { id: `row-${Date.now()}-${current.items.length}`, name: '', pack: '', batchNo: '', expiryDate: '', qty: 1, rate: 0, mrp: 0, gstPercent: 12 }],
                  }))}
                  className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-white/10 px-3 text-sm text-slate-100"
                >
                  <Plus size={15} /> Add row
                </button>
              </div>
              <div className="space-y-3">
                {scan.items.map((item, index) => (
                  <article key={item.id || index} className="rounded-xl border border-white/10 bg-ink-950/70 p-3">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Item {index + 1}</span>
                      <button
                        type="button"
                        onClick={() => setScan((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }))}
                        aria-label={`Remove scanned item ${index + 1}`}
                        className="rounded-md p-2 text-slate-400 hover:bg-red-400/10 hover:text-red-200"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {[
                        ['name', 'Name', 'text'], ['pack', 'Pack', 'text'], ['qty', 'Qty', 'number'], ['rate', 'Rate ₹', 'number'], ['mrp', 'MRP ₹', 'number'], ['gstPercent', 'GST %', 'number'], ['batchNo', 'Batch', 'text'], ['expiryDate', 'Expiry', 'text'],
                      ].map(([key, label, type]) => (
                        <label key={key} className="grid min-w-0 gap-1 text-[11px] text-slate-400">
                          {label}
                          <input
                            type={type}
                            min={type === 'number' ? 0 : undefined}
                            max={key === 'gstPercent' ? 100 : undefined}
                            step={key === 'qty' ? '1' : '0.01'}
                            value={item[key] ?? ''}
                            onChange={(event) => updateItem(index, key, event.target.value)}
                            className="field min-w-0 px-2 text-sm"
                          />
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-right text-sm font-bold tabular-nums text-white">
                      Line total ₹{(Number(item.qty || 0) * Number(item.rate || 0)).toFixed(2)}
                    </p>
                  </article>
                ))}
              </div>
            </div>
            <footer className="flex gap-2 border-t border-white/10 p-3">
              <button type="button" onClick={() => setScan(null)} className="btn-secondary flex-1">Retake photo</button>
              <button type="button" disabled={!scan.items.some((item) => String(item.name || '').trim())} onClick={() => onFill(normalizeFullBillScan(scan))} className="btn-primary flex-1">
                Fill Into Bill
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
