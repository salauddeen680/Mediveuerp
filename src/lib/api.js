import { Capacitor } from '@capacitor/core';

const NATIVE_FALLBACK_ORIGIN = 'https://www.mediveu.site';

function nativeApiOrigin() {
  const configured = String(import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configured) return NATIVE_FALLBACK_ORIGIN;
  try {
    const url = new URL(configured);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : NATIVE_FALLBACK_ORIGIN;
  } catch {
    return NATIVE_FALLBACK_ORIGIN;
  }
}

// Browsers always call same-origin relative paths so the API follows whichever
// host serves the app. Only Capacitor (no web origin) needs an absolute base URL.
export function getApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return Capacitor.isNativePlatform() ? `${nativeApiOrigin()}${normalizedPath}` : normalizedPath;
}

export const apiUrl = getApiUrl;

export async function parseApiResponse(response, invalidResponseMessage) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error(invalidResponseMessage);
  }

  try {
    return await response.json();
  } catch {
    throw new Error(invalidResponseMessage);
  }
}
