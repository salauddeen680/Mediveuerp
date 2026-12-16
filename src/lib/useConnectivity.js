import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../firebase';

const CHECK_INTERVAL_MS = 30000;

// Returns 'online' | 'offline' | 'sync-issue'. Uses a one-shot server read of
// stores/{storeId} (never onSnapshot) so a failing Firestore connection is shown
// instead of a misleading "Synced" badge.
export default function useConnectivity(storeId) {
  const [browserOnline, setBrowserOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const [readOk, setReadOk] = useState(true);
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (!storeId || (typeof navigator !== 'undefined' && !navigator.onLine) || checking.current) return;
    checking.current = true;
    try {
      await getDocFromServer(doc(db, 'stores', String(storeId)));
      setReadOk(true);
    } catch (error) {
      console.warn('Firestore connectivity check failed:', error?.code || error?.message);
      setReadOk(false);
    } finally {
      checking.current = false;
    }
  }, [storeId]);

  useEffect(() => {
    const onOnline = () => { setBrowserOnline(true); void check(); };
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, [check]);

  if (!browserOnline) return 'offline';
  return readOk ? 'online' : 'sync-issue';
}
