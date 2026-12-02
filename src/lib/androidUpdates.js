import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { version as webVersion } from '../../package.json';

export const APP_VERSION_CODE = Number(import.meta.env.VITE_APP_VERSION_CODE) || 217819300;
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
  if (!response.ok) throw new Error('Release information is unavailable.');
  const release = await response.json();
  const match = String(release.tag_name || '').match(/^v?1\.0\.(\d+)$/);
  const asset = Array.isArray(release.assets) && release.assets.find((item) => /\.apk$/i.test(item.name || '') && item.browser_download_url);
  if (!match || !asset) throw new Error('The latest GitHub release has no versioned APK metadata.');
  return validateMetadata({ latestVersionCode: Number(match[1]), latestVersionName: `1.0.${match[1]}`, apkUrl: asset.browser_download_url, releaseNotes: release.body, forceUpdate: false });
}

export async function checkAndroidUpdate({ manual = false } = {}) {
  if (!nativeAndroid()) { publish({ error: 'APK updates are available in the Android app.', checking: false }); return state; }
  if (checkPromise) { await checkPromise; if (manual && state.available) publish({ open: true }); return state; }
  publish({ checking: true, error: '' });
  checkPromise = (async () => {
    const info = await App.getInfo();
    const currentVersionCode = Number(info.build);
    if (!Number.isSafeInteger(currentVersionCode) || currentVersionCode <= 0) throw new Error('Installed Android version could not be read.');
    let metadata;
    if (auth.currentUser) {
      const snapshot = await getDocFromServer(doc(db, 'appConfig', 'androidUpdate'));
      metadata = snapshot.exists() ? validateMetadata(snapshot.data()) : await githubRelease();
    } else metadata = await githubRelease();
    const available = metadata.latestVersionCode > currentVersionCode;
    publish({ ...metadata, currentVersion: info.version, currentVersionCode, available, open: available, checking: false, error: '' });
    return state;
  })().catch(() => { publish({ checking: false, error: 'Could not check for app updates. Please try again.' }); return state; }).finally(() => { checkPromise = undefined; });
  return checkPromise;
}

export function dismissAndroidUpdate() { if (!state.forceUpdate) publish({ open: false }); }
export async function openAndroidUpdate() { if (state.available && state.apkUrl) await Browser.open({ url: state.apkUrl }); }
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
