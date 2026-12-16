export const SUPER_ADMIN_EMAIL = 'admin@mediveu.com';

// Single Super Admin rule shared by the client. Mirrors server/billing.js and
// firestore.rules: `admin === true` custom claim OR the configured email
// (case-insensitive). email_verified is intentionally not required.
export function isSuperAdminIdentity({ email, claims } = {}) {
  if (claims?.admin === true) return true;
  return String(email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export async function isSuperAdminUser(user, { forceRefresh = false } = {}) {
  if (!user) return false;
  if (isSuperAdminIdentity({ email: user.email })) return true;
  try {
    const result = await user.getIdTokenResult(forceRefresh);
    return isSuperAdminIdentity({ email: user.email, claims: result.claims });
  } catch {
    return false;
  }
}

export function superAdminRejection(user) {
  const email = user?.email || 'unknown email';
  return `This Firebase account (${email}) is not authorized for Super Admin access. It needs the admin custom claim or the ${SUPER_ADMIN_EMAIL} email.`;
}
