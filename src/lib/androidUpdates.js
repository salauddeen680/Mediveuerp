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
const RELEASE_REPO = import.meta.env.VITE_GITHUB_RELEASE_REPO || 'alauddinjp681-sudo/Mediveuerp';
const RELEASE_URL = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${RELEASE_REPO}/releases/latest`;
const REQUEST_TIMEOUT_MS = 10000;
const RESUME_RECHECK_MS = 10 * 60 * 1000;
let lastCheckAt = 0;

function withTimeout(promise, ms = REQUEST_TIMEOUT_MS) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Update check timed out.')), ms); })]).finally(() => clearTimeout(timer));
}

// Share/viewer links (Google Drive "view", GitHub "blob") return an HTML page instead of
// the APK, so convert them to their direct-download form.
function normalizeApkUrl(value) {
  const url = new URL(value);
  if (url.hostname === 'drive.google.com') {
    const id = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || url.searchParams.get('id');
    if (id) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  }
  if (url.hostname === 'github.com' && /\/blob\//.test(url.pathname)) url.pathname = url.pathname.replace('/blob/', '/raw/');
  if (url.hostname === 'www.dropbox.com' || url.hostname === 'dropbox.com') url.searchParams.set('dl', '1');
  return url.href;
}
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
  try { url = new URL(normalizeApkUrl(String(data?.apkUrl || '').trim())); } catch { throw new Error('Invalid APK update URL.'); }
  if (!Number.isSafeInteger(code) || code <= 0 || !name || name.length > 100 || url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid update metadata.');
  let releasePageUrl = RELEASES_PAGE_URL;
  try { const page = new URL(data?.releasePageUrl); if (page.protocol === 'https:') releasePageUrl = page.href; } catch { /* keep default */ }
  return { latestVersionCode: code, latestVersionName: name, apkUrl: url.href, releasePageUrl, releaseNotes: String(data.releaseNotes || '').slice(0, 10000), forceUpdate: data.forceUpdate === true };
}

async function githubRelease() {
  try {
    const response = await withTimeout(fetch(RELEASE_URL, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }));
    // 404 means the repo is private or has no published release; 403 is the API rate limit.
    if (!response.ok) return null;
    const release = await response.json();
    if (release.draft || release.prerelease) return null;
    const version = parseReleaseTag(release.tag_name);
    const asset = Array.isArray(release.assets) && release.assets.find((item) => /\.apk$/i.test(item.name || '') && item.browser_download_url && item.state !== 'starter');
    if (!version || !asset) return null;
    return validateMetadata({ ...version, apkUrl: asset.browser_download_url, releasePageUrl: release.html_url, releaseNotes: release.body, forceUpdate: false });
  } catch {
    return null;
  }
}

async function firestoreRelease() {
  if (!auth.currentUser) return null;
  try {
    const snapshot = await withTimeout(getDocFromServer(doc(db, 'appConfig', 'androidUpdate')));
    return snapshot?.exists() ? validateMetadata(snapshot.data()) : null;
  } catch {
    return null;
  }
}

// Use whichever source advertises the newest build so a stale Firestore record can't
// pin users to an old release. On a tie, prefer GitHub's verified public asset URL
// but keep Firestore's forceUpdate/notes.
function pickNewest(remote, github) {
  if (!remote) return github;
  if (!github) return remote;
  if (github.latestVersionCode > remote.latestVersionCode) return github;
  if (remote.latestVersionCode > github.latestVersionCode) return remote;
  return { ...remote, apkUrl: github.apkUrl, releasePageUrl: github.releasePageUrl, releaseNotes: remote.releaseNotes || github.releaseNotes };
}

export async function checkAndroidUpdate({ manual = false } = {}) {
  if (!nativeAndroid()) { publish({ error: 'APK updates are available in the Android app.', checking: false }); return state; }
  if (checkPromise) { await checkPromise; if (manual && state.available) publish({ open: true }); return state; }
  publish({ checking: true, error: '' });
  checkPromise = (async () => {
    const info = await App.getInfo();
    const currentVersionCode = Number(info.build);
    if (!Number.isSafeInteger(currentVersionCode) || currentVersionCode <= 0) throw new Error('Installed Android version could not be read.');
    lastCheckAt = Date.now();
    const [remote, github] = await Promise.all([firestoreRelease(), githubRelease()]);
    const metadata = pickNewest(remote, github);
    const available = !!metadata && metadata.latestVersionCode > currentVersionCode;
    if (manual && !metadata) throw new Error('No published release found.');
    publish({ latestVersionCode: null, latestVersionName: '', apkUrl: '', releasePageUrl: RELEASES_PAGE_URL, releaseNotes: '', forceUpdate: false, ...metadata, currentVersion: info.version, currentVersionCode, available, open: available && (manual || !state.dismissedCode || state.dismissedCode < metadata.latestVersionCode || metadata.forceUpdate), checking: false, error: '' });
    return state;
  })().catch((error) => {
    const offline = !navigator.onLine || error instanceof TypeError;
    const noRelease = error?.message === 'No published release found.';
    publish({ checking: false, error: manual ? (noRelease ? 'No published update was found. You are on the latest available version.' : offline ? 'Unable to check for updates. Please check your internet connection.' : 'Could not check for updates. Please try again.') : '' });
    return state;
  }).finally(() => { checkPromise = undefined; });
  return checkPromise;
}

export function dismissAndroidUpdate() { if (!state.forceUpdate) publish({ open: false, dismissedCode: state.latestVersionCode }); }

async function openExternal(url) {
  try {
    await Browser.open({ url });
    return true;
  } catch (error) {
    console.warn('[Android updates] Native browser could not open link.', error);
    try {
      return !!window.open(url, '_system', 'noopener,noreferrer');
    } catch (fallbackError) {
      console.warn('[Android updates] WebView link fallback failed.', fallbackError);
      return false;
    }
  }
}

export async function openAndroidUpdate() {
  if (!state.available || !state.apkUrl) throw new Error('No Android update is currently available.');
  if (await openExternal(state.apkUrl)) return;
  // A direct link that can't be opened (expired, private, or blocked) still has the
  // public release page as a fallback where the user can download the APK manually.
  if (state.releasePageUrl && state.releasePageUrl !== state.apkUrl && await openExternal(state.releasePageUrl)) return;
  throw new Error('Could not open the APK download. Use the secure link below or copy it.');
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
  // Long-lived sessions otherwise never notice a release published after launch.
  const resumeHandle = App.addListener('resume', () => {
    if (Date.now() - lastCheckAt > RESUME_RECHECK_MS) void checkAndroidUpdate();
  });
  return () => {
    unsubscribe();
    window.removeEventListener('online', onOnline);
    void Promise.resolve(resumeHandle).then((handle) => handle?.remove?.()).catch(() => {});
  };
}
