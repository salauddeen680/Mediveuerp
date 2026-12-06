import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { Copy, Download, Share2, X } from 'lucide-react';
import { lockBodyScroll } from '../ui';

export default function ShareSheet({ file, fileName, text, onClose, showToast }) {
  useEffect(() => {
    if (!file) return undefined;
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, [file]);
  if (!file) return null;
  const shareSystem = async () => {
    try {
      if (Capacitor.isNativePlatform() || navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: fileName, text, files: [file] });
        onClose();
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: fileName, text });
        onClose();
        return;
      }
      throw new Error('System sharing is unavailable in this browser.');
    } catch (error) {
      if (error.name !== 'AbortError') showToast?.(error.message || 'Sharing was not available.', 'error');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileName}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
    onClose();
  };
  const copySummary = async () => {
    try { await navigator.clipboard.writeText(text); showToast?.('Bill summary copied.'); onClose(); }
    catch { showToast?.('Could not copy the bill summary.', 'error'); }
  };
  const shareWhatsapp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    onClose();
  };
  return <div className="fixed inset-0 z-[110] flex items-end justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="share-bill-title">
    <section className="max-h-[88dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-slate-950 p-5 text-white shadow-2xl">
      <header className="mb-4 flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-sky">Invoice actions</p><h2 id="share-bill-title" className="mt-1 text-lg font-black">Share bill</h2></div><button type="button" aria-label="Close share options" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={18} /></button></header>
      <div className="grid gap-2">
        <button type="button" onClick={shareSystem} className="flex min-h-12 items-center gap-3 rounded-xl bg-brand-sky px-4 font-bold text-slate-950"><Share2 size={18} /> Share via System</button>
        <button type="button" onClick={download} className="flex min-h-12 items-center gap-3 rounded-xl border border-white/10 px-4 font-semibold hover:bg-white/5"><Download size={18} /> Download PDF</button>
        <button type="button" onClick={copySummary} className="flex min-h-12 items-center gap-3 rounded-xl border border-white/10 px-4 font-semibold hover:bg-white/5"><Copy size={18} /> Copy Bill Summary</button>
        <button type="button" onClick={shareWhatsapp} className="flex min-h-12 items-center gap-3 rounded-xl border border-white/10 px-4 font-semibold hover:bg-white/5">WhatsApp</button>
      </div>
    </section>
  </div>;
}
