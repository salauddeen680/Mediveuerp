export function parseReleaseTag(tag) {
  const name = typeof tag === 'string' ? tag.trim() : '';
  const explicitCode = name.match(/^v?(1\.0\.\d+)\+(\d+)$/i);
  if (explicitCode) {
    const latestVersionCode = Number(explicitCode[2]);
    if (!Number.isSafeInteger(latestVersionCode) || latestVersionCode <= 0 || latestVersionCode > 2100000000) return null;
    return { latestVersionCode, latestVersionName: explicitCode[1] };
  }
  const suffix = name.match(/(\d+)$/);
  if (!suffix || name.length > 100) return null;
  const latestVersionCode = Number(suffix[1]);
  if (!Number.isSafeInteger(latestVersionCode) || latestVersionCode <= 0 || latestVersionCode > 2100000000) return null;
  return { latestVersionCode, latestVersionName: name.replace(/^v(?=\d)/i, '') };
}
