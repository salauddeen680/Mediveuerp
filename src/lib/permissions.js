export const DEFAULT_STAFF_PERMISSIONS = {
  canCreateBill: true,
  canEditOrDeleteBill: false,
  maxDiscountPercent: 5,
  canViewPurchaseRateAndProfit: false,
  canAddOrImportStock: false,
  canDeleteOrAdjustStock: false,
  canManageKhata: false,
  canViewReportsAndGst: false,
  isActive: true,
};

export const MANAGER_PERMISSIONS = {
  ...DEFAULT_STAFF_PERMISSIONS,
  canEditOrDeleteBill: true,
  maxDiscountPercent: 10,
  canViewPurchaseRateAndProfit: true,
  canAddOrImportStock: true,
  canManageKhata: true,
  canViewReportsAndGst: true,
};

export function permissionsFor(member = {}) {
  member = member || {};
  const roleDefaults = member.role === 'manager' ? MANAGER_PERMISSIONS : DEFAULT_STAFF_PERMISSIONS;
  return { ...roleDefaults, ...(member.permissions || {}), ...Object.fromEntries(Object.keys(roleDefaults).filter((key) => member[key] !== undefined).map((key) => [key, member[key]])) };
}

export function canStaffAccess(member, permission) {
  if (member?.role === 'owner') return true;
  const permissions = permissionsFor(member);
  return permissions.isActive !== false && permissions[permission] !== false;
}
