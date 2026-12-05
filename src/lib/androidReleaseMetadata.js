export function compareSemver(left, right) {
  const parse = (value) => {
    if (typeof value !== 'string' || !/^\d+(?:\.\d+){0,2}$/.test(value)) return null;
    const parts = value.split('.').map(Number);
    return parts.every(Number.isSafeInteger) ? [...parts, 0, 0].slice(0, 3) : null;
  };
  const leftParts = parse(left);
  const rightParts = parse(right);
  if (!leftParts || !rightParts) return null;
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] > rightParts[index] ? 1 : -1;
  }
  return 0;
}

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
