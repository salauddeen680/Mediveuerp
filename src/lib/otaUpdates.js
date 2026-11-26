import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

export const UPDATE_MANIFEST_URL = 'https://www.mediveu.site/app-version.json';
export const APK_URL = 'https://www.mediveu.site/mediveu.apk';
const INITIAL_VERSION = '1.0.37';
const REMIND_LATER_PREFIX = 'mediveu-update-remind-';
const REMIND_LATER_MS = 24 * 60 * 60 * 1000;
let updateState = { checking: false, downloading: false, downloadProgress: 0, currentVersion: INITIAL_VERSION, status: 'idle', otaReady: false, apkUpdate: false };
let checkPromise;
let manifestCache;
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

export function isNewerVersion(latest, current) {
  const parse = (version) => {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return null;
    const parts = version.split('.').map(Number);
    return parts.every(Number.isSafeInteger) ? parts : null;
  };
  const latestParts = parse(latest);
  const currentParts = parse(current);
  if (!latestParts || !currentParts) return false;
  for (let index = 0; index < 3; index += 1) {
    if (latestParts[index] !== currentParts[index]) return latestParts[index] > currentParts[index];
  }
  return false;
}

function isRemindedForVersion(version) {
  try {
    const remindedAt = Number(localStorage.getItem(`${REMIND_LATER_PREFIX}${version}`));
    return Number.isFinite(remindedAt) && Date.now() - remindedAt < REMIND_LATER_MS;
  } catch {
    return false;
  }
}

export function remindLater(version = updateState.availableVersion) {
  if (!version) return;
  try {
    localStorage.setItem(`${REMIND_LATER_PREFIX}${version}`, String(Date.now()));
  } catch {
    // Update reminders are best-effort when browser storage is unavailable.
  }
  publish({ apkUpdate: false, otaReady: false, status: 'current' });
}

function getSameSiteUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, UPDATE_MANIFEST_URL);
    return url.origin === new URL(UPDATE_MANIFEST_URL).origin ? url.href : null;
  } catch {
    return null;
  }
}

export async function checkForUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return updateState;
  if (checkPromise) return checkPromise;
  publish({ checking: true, status: 'checking', error: '' });
  checkPromise = (async () => {
    const [response, appInfo, currentBundle] = await Promise.all([
      fetch(UPDATE_MANIFEST_URL, { cache: 'no-store' }),
      App.getInfo(),
      CapacitorUpdater.current().catch(() => null),
    ]);
    if (!response.ok) throw new Error(`Update manifest returned ${response.status}`);
    const manifest = await response.json();
    const latestVersion = manifest?.version;
    const currentVersion = appInfo.version;
    if (!isNewerVersion(latestVersion, currentVersion)) {
      manifestCache = null;
      publish({ currentVersion, latestVersion, availableVersion: null, bundleUrl: null, apkUpdate: false, otaReady: false, status: 'current', checking: false });
      return updateState;
    }

    const bundleUrl = manifest?.webVersion === latestVersion ? getSameSiteUrl(manifest?.bundleUrl) : null;
    const minNativeVersion = manifest?.minNativeVersion;
    const apkUpdate = manifest?.requiresNativeApkUpdate === true
      && isNewerVersion(minNativeVersion, currentVersion)
      && getSameSiteUrl(manifest?.apkUrl) === APK_URL;
    const currentBundleVersion = currentBundle?.version || currentVersion;
    const otaReady = !apkUpdate && Boolean(bundleUrl) && isNewerVersion(latestVersion, currentBundleVersion);
    const availableVersion = apkUpdate || otaReady ? latestVersion : null;
    manifestCache = availableVersion && !isRemindedForVersion(availableVersion)
      ? { version: latestVersion, bundleUrl, apkUpdate, otaReady }
      : null;
    publish({
      currentVersion,
      latestVersion,
      availableVersion: manifestCache?.version || null,
      bundleUrl: manifestCache?.bundleUrl || null,
      otaReady: Boolean(manifestCache?.otaReady),
      apkUpdate: Boolean(manifestCache?.apkUpdate),
      status: manifestCache ? 'ready' : 'current',
      checking: false,
      error: '',
    });
    return updateState;
  })().catch((error) => {
    console.warn('[Updates] Check failed; continuing with the installed app.', error);
    manifestCache = null;
    publish({ checking: false, status: 'error', error: 'Could not check for updates. Please try again.', availableVersion: null, bundleUrl: null, otaReady: false, apkUpdate: false });
    return updateState;
  }).finally(() => { checkPromise = undefined; });
  return checkPromise;
}

export async function applyOtaUpdate() {
  const update = manifestCache;
  if (!update?.otaReady || !update.bundleUrl || updateState.downloading) return;
  let downloadListener;
  publish({ downloading: true, downloadProgress: 0, error: '', status: 'downloading' });
  try {
    downloadListener = await CapacitorUpdater.addListener('download', (event) => {
      const percent = Number(event?.percent);
      if (Number.isFinite(percent)) publish({ downloadProgress: Math.max(0, Math.min(100, Math.round(percent))) });
    });
    const bundle = await CapacitorUpdater.download({ url: update.bundleUrl, version: update.version });
    await CapacitorUpdater.set({ id: bundle.id });
  } catch (error) {
    console.warn('[Updates] OTA download failed.', error);
    publish({ downloading: false, status: 'error', error: 'The update could not be downloaded. Check your connection and retry.' });
  } finally {
    await downloadListener?.remove();
  }
}

export async function openApkUpdate() {
  if (!updateState.apkUpdate || !manifestCache?.apkUpdate) return;
  const downloadLink = document.createElement('a');
  downloadLink.href = APK_URL;
  downloadLink.download = 'mediveu.apk';
  downloadLink.rel = 'noopener';
  document.body.append(downloadLink);
  downloadLink.click();
  downloadLink.remove();
}

export function initializeOtaUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return undefined;
  void CapacitorUpdater.notifyAppReady().catch((error) => console.warn('[Updates] App-ready confirmation failed.', error));
  if (navigator.onLine) void checkForUpdates();
  window.addEventListener('online', checkForUpdates);
  return () => window.removeEventListener('online', checkForUpdates);
}
