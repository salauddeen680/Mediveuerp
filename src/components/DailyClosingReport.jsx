import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { getDocs } from 'firebase/firestore';
import { Clipboard, MessageCircle, X } from 'lucide-react';
import { storeCollection } from '../lib/storeAccess';
import { buildDailyClosingReport, formatDailyClosingReport } from '../lib/dailyClosing';
import { formatMoney } from '../lib/format';
import { Button, Card, lockBodyScroll } from './ui';

export default function DailyClosingReport({ activeStoreId, storeName, data = {}, showToast = () => {} }) {
  const [open, setOpen] = useState(false);
  const [pendingDeliveries, setPendingDeliveries] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    const releaseScrollLock = lockBodyScroll();
    return releaseScrollLock;
  }, [open]);

  useEffect(() => {
    if (!activeStoreId) {
      setPendingDeliveries(0);
      return undefined;
    }
    setPendingDeliveries(0);
    let active = true;
    getDocs(storeCollection(activeStoreId, 'deliveries'))
      .then((snapshot) => {
        if (active) setPendingDeliveries(snapshot.docs.filter((entry) => !['delivered', 'completed', 'cancelled', 'canceled'].includes(String(entry.data().status || '').toLowerCase())).length);
      })
      .catch(() => { if (active) setPendingDeliveries(0); });
    return () => { active = false; };
  }, [activeStoreId]);

  const report = useMemo(() => buildDailyClosingReport({
    storeName: storeName || 'My Store',
    bills: data.bills || [],
    expenses: data.expenses || [],
    customerTransactions: data.customerTransactions || [],
    inventory: data.inventory || [],
    pendingDeliveries,
  }), [storeName, data.bills, data.expenses, data.customerTransactions, data.inventory, pendingDeliveries]);
  const summary = useMemo(() => formatDailyClosingReport(report), [report]);

  const share = async () => {
    if (Capacitor.isNativePlatform()) {
      try { await Share.share({ title: 'Daily Closing Report', text: summary, dialogTitle: 'Share daily closing report' }); }
      catch (error) { if (error?.message) showToast('Report sharing was not available.', 'error'); }
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(summary)}`, '_blank', 'noopener,noreferrer');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      showToast('Daily closing report copied.');
    } catch {
      showToast('Could not copy the report.', 'error');
    }
  };

  return <>
    <Button type="button" onClick={() => setOpen(true)}><MessageCircle size={16} /> Send Daily Closing Report</Button>
    {open && <div className="fixed inset-0 z-[110] flex items-end justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-slate-950 p-5 text-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="daily-closing-title">
        <header className="mb-4 flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-sky">Owner night summary</p><h2 id="daily-closing-title" className="mt-1 text-xl font-black">Daily closing report</h2><p className="mt-1 text-sm text-slate-400">{report.storeName} · {report.date}</p></div><button type="button" aria-label="Close report preview" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={18} /></button></header>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[
            ['Bills', String(report.billCount)], ['Gross sales', formatMoney(report.grossSales)], ['Cash', formatMoney(report.cash)],
            ['Online / UPI', formatMoney(report.online)], ['Credit / Due', formatMoney(report.due)], ['Udhaari collected', formatMoney(report.udhaariCollected)],
            ['Expenses', formatMoney(report.expenseTotal)], ['Est. net profit', formatMoney(report.estimatedNetProfit)], ['Low stock / Pending', `${report.lowStockCount} / ${report.pendingDeliveries}`],
          ].map(([label, value]) => <Card key={label} className="min-w-0 p-3"><p className="text-xs leading-relaxed text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-bold tabular text-white">{value}</p></Card>)}
        </div>
        <div className="mt-4 max-h-36 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.03] p-3"><pre className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">{summary}</pre></div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row"><Button type="button" className="flex-1" onClick={share}><MessageCircle size={16} />{Capacitor.isNativePlatform() ? 'Share report' : 'Share on WhatsApp'}</Button><Button type="button" variant="secondary" className="flex-1" onClick={copy}><Clipboard size={16} />Copy Summary</Button></div>
      </section>
    </div>}
  </>;
}
