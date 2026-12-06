import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import { createSharedB2BBill } from '../../lib/b2bBills';
import { formatMoney } from '../../lib/format';
import { Button, Card, lockBodyScroll } from '../ui';

export default function B2BBillShare({ bill, storeId, userId, showToast, compact = false }) {
  const [open, setOpen] = useState(false);
  const [shared, setShared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, [open]);

  const create = async () => {
    if (shared || busy) return;
    setBusy(true);
    try {
      setShared(await createSharedB2BBill(bill, storeId, userId));
    } catch (error) {
      showToast?.(error.message || 'Could not create a B2B bill link.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value, message) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      showToast?.(message);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      showToast?.('Clipboard access is unavailable. Select and copy the text instead.', 'error');
    }
  };

  const shareOnWhatsApp = () => {
    if (!shared) return;
    const text = [
      `B2B Bill ${shared.shareCode}`,
      `Seller: ${shared.payload.seller.storeName || 'Store'}`,
      `Invoice: ${shared.payload.invoiceNumber || '—'} · ${shared.payload.items.length} item(s)`,
      `Total: ${formatMoney(shared.payload.totals.grandTotal)}`,
      shared.url,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const downloadJson = () => {
    if (!shared) return;
    const file = new Blob([JSON.stringify(shared.payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${shared.shareCode}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <Button type="button" variant={compact ? 'secondary' : 'outline'} size={compact ? 'sm' : 'default'} onClick={() => { setOpen(true); void create(); }} disabled={!bill || bill.status === 'draft'}>
      <Share2 size={15} /> Share Bill-to-Bill (B2B)
    </Button>
    {open && <div className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="b2b-share-title">
      <section className="max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-ink-950 p-5 text-white shadow-2xl">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-widest text-brand-sky">Business invoice</p><h2 id="b2b-share-title" className="mt-1 text-lg font-black">Share bill-to-bill</h2><p className="mt-1 text-xs text-slate-400">Share only the invoice and item details needed by the receiving store.</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close B2B share" className="rounded-lg p-2 text-slate-400 hover:bg-white/10">×</button>
        </header>
        {busy && <p className="py-6 text-center text-sm text-slate-300" role="status">Creating a secure bill code…</p>}
        {!busy && shared && <div className="grid gap-3">
          <Card className="grid gap-2 border-white/10 bg-white/[0.04] p-4">
            <div className="text-xs uppercase tracking-wide text-slate-400">Bill Code</div>
            <div className="flex flex-wrap items-center justify-between gap-2"><strong className="font-mono text-2xl tracking-widest text-white">{shared.shareCode}</strong><Button type="button" size="sm" variant="secondary" onClick={() => copy(shared.shareCode, 'Bill code copied.')}>{copied ? <Check size={14} /> : <Copy size={14} />} Copy code</Button></div>
            <label className="grid gap-1 text-xs text-slate-400">Share link<input readOnly value={shared.url} className="w-full rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-xs text-slate-200" onFocus={(event) => event.target.select()} /></label>
          </Card>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button type="button" onClick={shareOnWhatsApp} className="sm:col-span-1"><Share2 size={15} /> Share on WhatsApp</Button>
            <Button type="button" variant="secondary" onClick={() => copy(shared.url, 'Bill link copied.')}><Copy size={15} /> Copy link</Button>
            <Button type="button" variant="secondary" onClick={downloadJson}><Download size={15} /> Export JSON</Button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">Anyone with this code and a signed-in Mediveu account can view the shared bill. Do not forward it outside your business relationship.</p>
        </div>}
        {!busy && !shared && <p role="alert" className="text-sm text-rose-300">The share link could not be created. Close this window and try again.</p>}
        <div className="mt-4 flex justify-end"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Done</Button></div>
      </section>
    </div>}
  </>;
}
