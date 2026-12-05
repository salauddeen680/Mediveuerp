import React, { useCallback, useEffect, useRef, useState } from 'react';
import { enableNetwork, getDocFromServer } from 'firebase/firestore';
import { db } from '../../firebase';
import { storeDocument } from '../../lib/storeAccess';

export default function OfflineQueueStatus({ storeId }) {
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    if (!storeId) { setPending(0); return []; }
    const { listOfflineBills } = await import('../../utils/offlineBillingQueue.js');
    const records = await listOfflineBills(storeId);
    setPending(records.length);
    return records;
  }, [storeId]);

  const syncNow = useCallback(async (manual = false) => {
    if (!storeId || !navigator.onLine || running.current) return;
    running.current = true;
    setSyncing(true);
    try {
      await enableNetwork(db);
      const records = await refresh();
      if (!records.length) return;
      const { removeOfflineBill } = await import('../../utils/offlineBillingQueue.js');
      for (const record of records) {
        if (record.storeId !== storeId || !record.billId || !record.offlineId) continue;
        const snapshot = await getDocFromServer(storeDocument(storeId, 'bills', record.billId));
        if (snapshot.exists() && snapshot.data().offlineId === record.offlineId) {
          await removeOfflineBill(storeId, record.offlineId);
        }
      }
      await refresh();
    } catch (error) {
      await refresh().catch(() => {});
      if (manual) console.warn('Offline bill synchronization is not complete yet:', error?.message || error);
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [refresh, storeId]);

  useEffect(() => {
    const update = () => { void refresh().then(() => { if (navigator.onLine) void syncNow(false); }).catch(() => {}); };
    update();
    window.addEventListener('online', update);
    window.addEventListener('mediveu:offline-queue-changed', update);
    const retryTimer = pending > 0 && navigator.onLine ? window.setInterval(() => void syncNow(false), 5000) : null;
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('mediveu:offline-queue-changed', update);
      if (retryTimer) window.clearInterval(retryTimer);
    };
  }, [pending, refresh, syncNow]);

  return <div className="flex shrink-0 items-center gap-1.5" aria-live="polite"><span className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-sky-400/20 bg-sky-400/5 px-2 py-1 text-[10px] font-semibold tabular-nums text-sky-100 sm:px-2.5 sm:text-xs"><span className="sm:hidden">Queue: {pending}</span><span className="hidden sm:inline">Offline Queue ({pending} pending)</span></span>{pending > 0 && <button type="button" onClick={() => void syncNow(true)} disabled={!navigator.onLine || syncing} className="min-h-9 shrink-0 rounded-full border border-white/10 px-2 py-1 text-[10px] font-semibold text-slate-200 disabled:opacity-50 sm:px-2.5 sm:text-xs">{syncing ? 'Syncing…' : 'Sync Now'}</button>}</div>;
}
