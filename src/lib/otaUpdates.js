import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

export const UPDATE_MANIFEST_URL = 'https://www.mediveu.site/app-version.json';
const APK_URL = 'https://www.mediveu.site/mediveu.apk';
let updateState = { checking: false, currentVersion: '1.0.0', status: 'idle', otaReady: false, apkUpdate: false };
let checkPromise;
const listeners = new Set();

function publish(patch) {
  updateState = { ...updateState, ...patch };
  listeners.forEach((listener) => listener(updateState));
}

export function subscribeToUpdates(listener) {
  listeners.add(listener);
  listener(updateState);
  return () => listeners.delete(listener);
}

export function getUpdateState() {
  return updateState;
}

function parseVersion(version) {
  const parts = String(version || '').split(/[+-]/, 1)[0].split('.');
  if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) return null;
  return parts.map(Number);
}

function isNewerVersion(candidate, current) {
  const candidateParts = parseVersion(candidate);
  if (!candidateParts) return false;
  const currentParts = parseVersion(current);
  if (!currentParts) return true;
  for (let index = 0; index < 3; index += 1) {
    if (candidateParts[index] !== currentParts[index]) return candidateParts[index] > currentParts[index];
  }
  return false;
}

async function queueBundle(manifest, currentVersion) {
  const webVersion = manifest?.webVersion || manifest?.version;
  if (!webVersion || !manifest?.bundleUrl || !isNewerVersion(webVersion, currentVersion)) return false;
  const url = new URL(manifest.bundleUrl);
  if (url.origin !== 'https://www.mediveu.site') return false;
  const downloaded = await CapacitorUpdater.download({ url: url.href, version: webVersion });
  publish({ otaReady: true, bundleId: downloaded.id, availableWebVersion: webVersion, status: 'ready' });
  return true;
}

export async function checkForUpdates() {
  if (checkPromise) return checkPromise;
  publish({ checking: true, status: 'checking' });
  checkPromise = (async () => {
    const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    const [response, appInfo, bundle] = await Promise.all([
      fetch(UPDATE_MANIFEST_URL, { cache: 'no-store' }),
      nativeAndroid ? App.getInfo().catch(() => null) : Promise.resolve(null),
      nativeAndroid ? CapacitorUpdater.current().catch(() => null) : Promise.resolve(null),
    ]);
    if (!response.ok) throw new Error(`Update manifest returned ${response.status}`);
    const manifest = await response.json();
    const currentVersion = appInfo?.version || '1.0.0';
    const latestApkVersion = Number(manifest?.latestApkVersion);
    const apkUpdate = nativeAndroid && Number.isFinite(latestApkVersion) && latestApkVersion > Number.parseInt(appInfo?.build || '0', 10);
    publish({ currentVersion, latestApkVersion, apkUrl: manifest?.apkUrl === APK_URL ? APK_URL : APK_URL, apkUpdate });
    const localBundleVersion = bundle?.version || currentVersion;
    if (nativeAndroid) await queueBundle(manifest, localBundleVersion);
    publish({ checking: false, status: updateState.otaReady || apkUpdate ? 'ready' : 'current' });
    return updateState;
  })().catch((error) => {
    console.warn('[Updates] Check failed; continuing with the installed app.', error);
    publish({ checking: false, status: 'error', error: 'Could not check for updates. Please try again.' });
    return updateState;
  }).finally(() => { checkPromise = undefined; });
  return checkPromise;
}

export async function applyOtaUpdate() {
  if (!updateState.bundleId) return;
  await CapacitorUpdater.set({ id: updateState.bundleId });
}

export async function openApkUpdate() {
  await Browser.open({ url: APK_URL });
}

export function initializeOtaUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  void CapacitorUpdater.notifyAppReady();
  void CapacitorUpdater.addListener('updateAvailable', (event) => {
    const bundle = event?.bundle;
    if (bundle?.id) publish({ otaReady: true, bundleId: bundle.id, availableWebVersion: bundle.version, status: 'ready' });
  });
  if (navigator.onLine) void checkForUpdates();
  window.addEventListener('online', checkForUpdates);
}
