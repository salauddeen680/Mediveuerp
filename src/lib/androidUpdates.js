import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { version as webVersion } from '../../package.json';
import { parseReleaseTag } from './androidReleaseMetadata';

export const APP_VERSION_CODE = Number(import.meta.env.VITE_APP_VERSION_CODE) || 217825000;
export const APP_VERSION = import.meta.env.VITE_APP_VERSION || webVersion;
const RELEASE_URL = 'https://api.github.com/repos/salauddeen680/Mediveuerp/releases/latest';
const nativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
let state = { currentVersion: APP_VERSION, currentVersionCode: APP_VERSION_CODE, checking: false, available: false, open: false, error: '' };
let checkPromise;
const listeners = new Set();
const publish = (patch) => { state = { ...state, ...patch }; listeners.forEach((listener) => listener(state)); };
export const getAndroidUpdateState = () => state;
export function subscribeAndroidUpdates(listener) { listeners.add(listener); listener(state); return () => listeners.delete(listener); }

function validateMetadata(data) {
  const code = Number(data?.latestVersionCode);
  const name = String(data?.latestVersionName || '').trim();
  let url;
  try { url = new URL(data?.apkUrl); } catch { throw new Error('Invalid APK update URL.'); }
  if (!Number.isSafeInteger(code) || code <= 0 || !name || name.length > 100 || url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid update metadata.');
  return { latestVersionCode: code, latestVersionName: name, apkUrl: url.href, releaseNotes: String(data.releaseNotes || '').slice(0, 10000), forceUpdate: data.forceUpdate === true };
}

async function githubRelease() {
  const response = await fetch(RELEASE_URL, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (!response.ok) return null;
  try {
    const release = await response.json();
    const version = parseReleaseTag(release.tag_name);
    const asset = Array.isArray(release.assets) && release.assets.find((item) => /\.apk$/i.test(item.name || '') && item.browser_download_url);
    if (!version || !asset) return null;
    return validateMetadata({ ...version, apkUrl: asset.browser_download_url, releaseNotes: release.body, forceUpdate: false });
  } catch {
    return null;
  }
}

export async function checkAndroidUpdate({ manual = false } = {}) {
  if (!nativeAndroid()) { publish({ error: 'APK updates are available in the Android app.', checking: false }); return state; }
  if (checkPromise) { await checkPromise; if (manual && state.available) publish({ open: true }); return state; }
  publish({ checking: true, error: '' });
  checkPromise = (async () => {
    const info = await App.getInfo();
    const currentVersionCode = Number(info.build);
    if (!Number.isSafeInteger(currentVersionCode) || currentVersionCode <= 0) throw new Error('Installed Android version could not be read.');
    let metadata = null;
    if (auth.currentUser) {
      const snapshot = await getDocFromServer(doc(db, 'appConfig', 'androidUpdate')).catch(() => null);
      if (snapshot?.exists()) {
        try { metadata = validateMetadata(snapshot.data()); } catch { metadata = null; }
      }
    }
    if (!metadata) metadata = await githubRelease();
    const available = !!metadata && metadata.latestVersionCode > currentVersionCode;
    publish({ latestVersionCode: null, latestVersionName: '', apkUrl: '', releaseNotes: '', forceUpdate: false, ...metadata, currentVersion: info.version, currentVersionCode, available, open: available, checking: false, error: '' });
    return state;
  })().catch((error) => {
    const offline = !navigator.onLine || error instanceof TypeError;
    publish({ checking: false, error: manual ? (offline ? 'Unable to check for updates. Please check your internet connection.' : 'Could not check for updates. Please try again.') : '' });
    return state;
  }).finally(() => { checkPromise = undefined; });
  return checkPromise;
}

export function dismissAndroidUpdate() { if (!state.forceUpdate) publish({ open: false }); }
export async function openAndroidUpdate() {
  if (!state.available || !state.apkUrl) throw new Error('No Android update is currently available.');
  try {
    await Browser.open({ url: state.apkUrl });
  } catch (error) {
    console.warn('[Android updates] Native browser could not open download.', error);
    try {
      const opened = window.open(state.apkUrl, '_system', 'noopener,noreferrer');
      if (opened) return;
    } catch (fallbackError) {
      console.warn('[Android updates] WebView download fallback failed.', fallbackError);
    }
    throw new Error('Could not open the APK download. Use the secure link below or copy it.');
  }
}
export function initializeAndroidUpdates() {
  if (!nativeAndroid()) return undefined;
  void App.getInfo().then((info) => {
    const code = Number(info.build);
    if (Number.isSafeInteger(code) && code > 0) publish({ currentVersion: info.version, currentVersionCode: code });
  }).catch(() => {});
  const unsubscribe = onAuthStateChanged(auth, () => { void checkAndroidUpdate(); });
  const onOnline = () => { void checkAndroidUpdate(); };
  window.addEventListener('online', onOnline);
  return () => { unsubscribe(); window.removeEventListener('online', onOnline); };
}
