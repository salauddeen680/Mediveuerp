import { Capacitor } from '@capacitor/core';

const configuredApiOrigin = (import.meta.env?.VITE_API_BASE_URL || 'https://www.mediveu.site').replace(/\/+$/, '');
const apiOrigin = configuredApiOrigin === 'https://mediveu.site' ? 'https://www.mediveu.site' : configuredApiOrigin;

export function getApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedPath.startsWith('/api/')) return `${apiOrigin}${normalizedPath}`;
  return Capacitor.isNativePlatform() ? `${apiOrigin}${normalizedPath}` : normalizedPath;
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
