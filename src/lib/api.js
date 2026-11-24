import { Capacitor } from '@capacitor/core';

const apiOrigin = (import.meta.env?.VITE_API_BASE_URL || 'https://mediveu.site').replace(/\/+$/, '');
const productionOrigin = 'https://mediveu.site';

export function getApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const isNonProductionOrigin = typeof window !== 'undefined' && window.location.origin !== productionOrigin;
  return Capacitor.isNativePlatform() || isNonProductionOrigin
    ? `${apiOrigin}${normalizedPath}`
    : normalizedPath;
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
