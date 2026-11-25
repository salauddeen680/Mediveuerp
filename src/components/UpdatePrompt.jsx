import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, RefreshCw, Smartphone, X } from 'lucide-react';
import { applyOtaUpdate, checkForUpdates, getUpdateState, openApkUpdate, subscribeToUpdates } from '../lib/otaUpdates';
import { Button, Modal } from './ui';

const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function UpdateBanner() {
  const [state, setState] = useState(getUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  if (!isNativeAndroid() || !state.otaReady) return null;
  return (
    <aside className="fixed bottom-[calc(5.25rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] left-3 right-3 z-[55] mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-brand-sky/30 bg-ink-900/95 p-4 shadow-2xl backdrop-blur sm:bottom-6" role="status" aria-live="polite">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-sky/10 text-brand-sky"><Download size={19} /></span>
      <div className="min-w-0 flex-1"><p className="font-semibold text-white">New update ready</p><p className="text-xs text-slate-400">Tap to update to version {state.availableWebVersion}</p></div>
      <Button onClick={() => void applyOtaUpdate()} className="shrink-0">Update Now</Button>
    </aside>
  );
}

export function ApkUpdateModal() {
  const [state, setState] = useState(getUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  if (!isNativeAndroid() || !state.apkUpdate) return null;
  return (
    <Modal isOpen={Boolean(state.apkUpdate)} onClose={() => setState((current) => ({ ...current, apkUpdate: false }))} title="Update MEDIVEU ERP" size="sm">
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-sky/10 text-brand-sky"><Smartphone size={24} /></span>
        <p className="mt-4 text-sm leading-relaxed text-slate-300">A newer app version is available. Update now to get the latest improvements.</p>
        <p className="mt-2 text-xs text-slate-500">Installed build {state.currentVersion} · Latest build {state.latestApkVersion}</p>
        <Button className="mt-5 w-full" onClick={() => void openApkUpdate()}>Update App</Button>
        <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300" onClick={() => setState((current) => ({ ...current, apkUpdate: false }))}><X size={13} /> Remind me later</button>
      </div>
    </Modal>
  );
}

export function UpdateActions() {
  const [state, setState] = useState(getUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  const status = state.checking ? 'Checking for updates…' : state.status === 'error' ? state.error : state.otaReady || state.apkUpdate ? 'An update is ready to install.' : state.status === 'current' ? 'You’re up to date.' : 'Check for the latest version.';
  return (
    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="text-sm font-semibold text-white">App version {state.currentVersion}</p><p className="mt-1 text-xs text-slate-400" role="status" aria-live="polite">{status}</p></div>
      <Button type="button" variant="secondary" disabled={state.checking} onClick={() => void checkForUpdates()}><RefreshCw size={15} className={state.checking ? 'animate-spin' : ''} /> Check for Updates</Button>
    </div>
  );
}
