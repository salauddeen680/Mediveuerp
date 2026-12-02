export function parseReleaseTag(tag) {
  const name = typeof tag === 'string' ? tag.trim() : '';
  const suffix = name.match(/(\d+)$/);
  if (!suffix || name.length > 100) return null;
  const latestVersionCode = Number(suffix[1]);
  if (!Number.isSafeInteger(latestVersionCode) || latestVersionCode <= 0 || latestVersionCode > 2100000000) return null;
  return { latestVersionCode, latestVersionName: name.replace(/^v(?=\d)/i, '') };
}
