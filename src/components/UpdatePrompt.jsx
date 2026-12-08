import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, RefreshCw, Smartphone, X } from 'lucide-react';
import { APK_URL, applyOtaUpdate, checkForUpdates, getUpdateState, openApkUpdate, remindLater, subscribeToUpdates } from '../lib/otaUpdates';
import { Button, Modal } from './ui';
import { checkAndroidUpdate, getAndroidUpdateState, subscribeAndroidUpdates } from '../lib/androidUpdates';

const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function UpdateBanner() {
  const [state, setState] = useState(getUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  if (!isNativeAndroid() || !state.otaReady || !state.availableVersion) return null;
  return (
    <aside className="fixed bottom-[calc(5.25rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] left-3 right-3 z-[55] mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-brand-sky/30 bg-ink-900/95 p-4 shadow-2xl backdrop-blur sm:bottom-6" role="status" aria-live="polite">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-sky/10 text-brand-sky"><Download size={19} /></span>
      <div className="min-w-0 flex-1"><p className="font-semibold text-white">New update ready</p><p className="text-xs text-slate-400">Tap to update to version {state.availableVersion}</p></div>
      <Button onClick={() => void applyOtaUpdate()} disabled={state.downloading} className="shrink-0">Update Now</Button>
    </aside>
  );
}

export function ApkUpdateModal() {
  const [state, setState] = useState(getUpdateState());
  const [androidUpdate, setAndroidUpdate] = useState(getAndroidUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  useEffect(() => subscribeAndroidUpdates(setAndroidUpdate), []);
  const isOpen = !androidUpdate.open && isNativeAndroid() && Boolean(state.availableVersion && (state.otaReady || state.apkUpdate));
  const applyUpdate = () => state.apkUpdate ? openApkUpdate() : applyOtaUpdate();
  const [copyStatus, setCopyStatus] = useState('');
  const dismiss = () => remindLater(state.availableVersion);
  const copyApkLink = async () => {
    try {
      await navigator.clipboard.writeText(APK_URL);
      setCopyStatus('copied');
    } catch (error) {
      console.warn('[Updates] Could not copy the APK download link.', error);
      setCopyStatus('failed');
    }
  };
  if (!isOpen) return null;
  return (
    <Modal isOpen={isOpen} onClose={dismiss} title="Update MEDIVEU ERP" size="sm">
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-sky/10 text-brand-sky"><Smartphone size={24} /></span>
        <p className="mt-4 text-sm leading-relaxed text-slate-300">A newer app version is available. Update now to get the latest improvements.</p>
        <p className="mt-2 text-xs text-slate-500">Current version {state.currentVersion} · New version {state.availableVersion}</p>
        {state.downloading && <div className="mt-5 text-left" role="status" aria-live="polite">
          <div className="mb-2 flex justify-between text-xs text-slate-300"><span>Downloading update...</span><span>{state.downloadProgress}%</span></div>
          <progress className="h-2 w-full accent-brand-sky" max="100" value={state.downloadProgress} aria-label={`Downloading update: ${state.downloadProgress}%`} />
        </div>}
        {state.error && <div className="mt-4 rounded-lg bg-red-500/10 p-3 text-left text-sm text-red-300" role="alert"><p>{state.error}</p>{state.apkUpdate && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="inline-flex min-h-10 items-center rounded-lg border border-red-300/25 px-3 text-sm text-red-100 underline" onClick={() => void openApkUpdate()}>Open APK download</button><button type="button" className="min-h-10 rounded-lg border border-red-300/25 px-3 text-sm text-red-100" onClick={() => void copyApkLink()}>{copyStatus === 'copied' ? 'Link copied' : copyStatus === 'failed' ? 'Copy failed' : 'Copy download link'}</button></div>}</div>}
        <Button className="mt-5 w-full" disabled={state.downloading} onClick={() => void applyUpdate()}>
          {state.downloading ? <><RefreshCw size={15} className="animate-spin" /> Downloading {state.downloadProgress}%</> : state.error ? 'Retry' : 'Update App'}
        </Button>
        {state.apkUpdate && <button type="button" className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-white/10 px-4 text-sm font-semibold text-slate-200 hover:bg-white/[0.06]" onClick={() => void openApkUpdate()}>Download in Browser</button>}
        <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300" onClick={dismiss}><X size={13} /> Remind me later</button>
      </div>
    </Modal>
  );
}

export function UpdateActions() {
  const [state, setState] = useState(getUpdateState());
  const [androidState, setAndroidState] = useState(getAndroidUpdateState());
  useEffect(() => subscribeToUpdates(setState), []);
  useEffect(() => subscribeAndroidUpdates(setAndroidState), []);
  const native = isNativeAndroid();
  const checking = state.checking || androidState.checking;
  const updateFound = Boolean(state.otaReady || state.apkUpdate || androidState.available);
  const status = checking ? 'Checking for updates…'
    : !native ? 'Updates install automatically in the Android app. The web app always loads the latest version.'
    : updateFound ? 'Update available. Open the update prompt to download it.'
    : androidState.error || (state.status === 'error' ? state.error : '') || `You are on the latest version v${androidState.currentVersion || state.currentVersion}.`;
  const checkNow = () => {
    void checkForUpdates();
    void checkAndroidUpdate({ manual: true });
  };
  return (
    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="text-sm font-semibold text-white">App version {state.currentVersion}</p><p className="mt-1 text-xs text-slate-400" role="status" aria-live="polite">{status}</p></div>
      <Button type="button" variant="secondary" disabled={checking || !native} onClick={checkNow}><RefreshCw size={15} className={state.checking ? 'animate-spin' : ''} /> Check for Updates</Button>
    </div>
  );
}
