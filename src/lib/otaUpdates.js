import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

const UPDATE_MANIFEST_URL = 'https://mediveu.site/app-version.json';
let updateCheckPromise;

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
    if (candidateParts[index] !== currentParts[index]) {
      return candidateParts[index] > currentParts[index];
    }
  }
  return false;
}

async function checkForUpdate() {
  if (Capacitor.getPlatform() !== 'android' || !navigator.onLine) return;
  if (updateCheckPromise) return updateCheckPromise;

  updateCheckPromise = (async () => {
    const response = await fetch(UPDATE_MANIFEST_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Update manifest returned ${response.status}`);
    const manifest = await response.json();
    if (!manifest?.version || !manifest?.bundleUrl) return;
    const bundleUrl = new URL(manifest.bundleUrl);
    if (bundleUrl.origin !== 'https://mediveu.site') return;

    const currentBundle = await CapacitorUpdater.current();
    if (!isNewerVersion(manifest.version, currentBundle?.version)) return;

    const downloadedBundle = await CapacitorUpdater.download({
      url: manifest.bundleUrl,
      version: manifest.version,
    });
    await CapacitorUpdater.set({ id: downloadedBundle.id });
  })()
    .catch((error) => {
      console.warn('[OTA] Update check failed; continuing with the installed app.', error);
    })
    .finally(() => {
      updateCheckPromise = undefined;
    });

  return updateCheckPromise;
}

export function initializeOtaUpdates() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;

  void CapacitorUpdater.notifyAppReady();
  if (navigator.onLine) void checkForUpdate();
  window.addEventListener('online', checkForUpdate);
}
