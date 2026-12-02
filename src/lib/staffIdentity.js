const FIREBASE_UID = /^[A-Za-z0-9_-]{20,}$/;

export function isFirebaseUid(value) {
  return FIREBASE_UID.test(String(value || '').trim());
}

export function staffDisplayName({ name, email, role } = {}, fallback = 'Former Staff') {
  const rawEmail = String(email || '').trim();
  const cleanName = String(name || '').trim();
  const cleanEmail = rawEmail || (cleanName.includes('@') ? cleanName : '');
  const validName = cleanName && cleanName !== cleanEmail && cleanName.toLowerCase() !== 'former staff' && !cleanName.includes('@') && !isFirebaseUid(cleanName) ? cleanName : '';
  if (!validName) return cleanEmail || fallback;
  const rawRole = String(role || '').trim();
  const cleanRole = rawRole ? `${rawRole[0].toUpperCase()}${rawRole.slice(1)}` : '';
  return `${validName}${cleanRole ? ` (${cleanRole})` : ''}${cleanEmail ? ` — ${cleanEmail}` : ''}`;
}
