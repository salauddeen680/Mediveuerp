import { Capacitor } from '@capacitor/core';

const apiOrigin = 'https://www.mediveu.site';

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
