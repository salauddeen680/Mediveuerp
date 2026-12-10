import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { Plus, Store } from 'lucide-react';
import { db } from '../../firebase';
import { readableFirebaseError } from '../../lib/firebaseError';

export default function StoreSwitcher({ user, activeStoreId, onSwitchStore, showToast }) {
  const [primary, setPrimary] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shopsVersion, setShopsVersion] = useState(0);
  const [name, setName] = useState('');
  const [storeType, setStoreType] = useState('pharmacy');
  const dialogRef = useRef(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      getDoc(doc(db, 'stores', user.uid)),
      getDocs(collection(db, 'stores', user.uid, 'branches')),
    ]).then(([primarySnapshot, branchSnapshot]) => {
      if (!active) return;
      setPrimary(primarySnapshot.exists() ? { storeId: primarySnapshot.id, ...primarySnapshot.data() } : null);
      setBranches(branchSnapshot.docs.map((entry) => ({ ...entry.data(), storeId: entry.id })).filter((entry) => entry.parentStoreId === user.uid && entry.status === 'Active'));
      setLoadError('');
    }).catch((error) => {
      if (active) setLoadError(readableFirebaseError(error, 'Shops could not be loaded.'));
    });
    return () => { active = false; };
  }, [user.uid, shopsVersion]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  const switchTo = async (id) => {
    setBusy(true);
    try { await onSwitchStore(id); }
    catch (error) { showToast(readableFirebaseError(error, 'Could not switch shops.'), 'error'); }
    finally { setBusy(false); }
  };

  const createBranch = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !navigator.onLine || busy) return;
    setBusy(true);
    let created = false;
    try {
      const branch = doc(collection(db, 'stores'));
      const batch = writeBatch(db);
      batch.set(branch, { ownerUid: user.uid, parentStoreId: user.uid, name: trimmed, storeType, status: 'Active', createdAt: serverTimestamp() });
      batch.set(doc(db, 'stores', branch.id, 'members', user.uid), { uid: user.uid, email: String(user.email || '').trim().toLowerCase(), role: 'owner', status: 'active', joinedAt: serverTimestamp() });
      batch.set(doc(db, 'stores', user.uid, 'branches', branch.id), { storeId: branch.id, name: trimmed, storeType, parentStoreId: user.uid, status: 'Active', createdAt: serverTimestamp() });
      await batch.commit();
      created = true;
      setShopsVersion((version) => version + 1);
      await setDoc(doc(db, 'stores', branch.id, 'settings', 'general'), { storeName: trimmed, storeType, businessType: storeType });
      setOpen(false);
      setName('');
      await onSwitchStore(branch.id);
      showToast('Shop created');
    } catch (error) {
      showToast(readableFirebaseError(error, created ? 'Shop created, but switching failed. Select it from the list.' : 'Shop could not be created.'), 'error');
    } finally { setBusy(false); }
  };

  return <div className="flex min-w-0 items-center gap-2">
    <label className="sr-only" htmlFor="active-shop">Active shop</label>
    <Store size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
    <select id="active-shop" value={activeStoreId || ''} onChange={(event) => switchTo(event.target.value)} disabled={busy || !primary || !!loadError} className="min-w-0 max-w-36 rounded-lg border border-white/10 bg-ink-900 px-2 py-2 text-sm text-white sm:max-w-52" aria-describedby={loadError ? 'shop-load-error' : undefined}>
      {primary && <option value={primary.storeId}>{primary.name || 'My Store'}</option>}
      {branches.map((branch) => <option key={branch.storeId} value={branch.storeId}>{branch.name}</option>)}
    </select>
    <button type="button" onClick={() => setOpen(true)} disabled={busy || !!loadError} className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10 disabled:opacity-50" aria-label="Add new shop or branch" title="Add new shop or branch"><Plus size={16} /></button>
    {loadError && <span id="shop-load-error" role="alert" title={loadError} className="text-sm text-red-300">Shops unavailable</span>}
    <dialog ref={dialogRef} onClose={() => setOpen(false)} className="w-[min(92vw,28rem)] rounded-2xl border border-white/10 bg-ink-900 p-6 text-white backdrop:bg-black/70">
      <form onSubmit={createBranch} className="flex flex-col gap-4">
        <div><h2 className="text-lg font-bold">Add new shop / branch</h2><p className="text-sm text-slate-400">This shop uses your primary store plan.</p></div>
        <label className="flex flex-col gap-1 text-sm font-medium">Shop name<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className="rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-white" /></label>
        <label className="flex flex-col gap-1 text-sm font-medium">Business type<select value={storeType} onChange={(event) => setStoreType(event.target.value)} className="rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-white"><option value="pharmacy">Medical / Pharmacy</option><option value="retail">General retail</option><option value="kirana">Kirana / Grocery</option><option value="electronics">Electronics</option><option value="garments">Garments</option><option value="hardware">Hardware</option></select></label>
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} disabled={busy} className="rounded-lg px-4 py-2 text-sm text-slate-300">Cancel</button><button type="submit" disabled={busy || !name.trim()} className="rounded-lg bg-brand-sky px-4 py-2 text-sm font-semibold text-ink-950 disabled:opacity-50">{busy ? 'Creating…' : 'Create shop'}</button></div>
      </form>
    </dialog>
  </div>;
}
