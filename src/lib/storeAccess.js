import { collection, doc } from 'firebase/firestore';
import { db } from '../firebase';

export const STORE_ROLES = ['owner', 'manager', 'worker', 'accountant'];

export const ROLE_LABELS = {
  owner: 'Shop Owner',
  manager: 'Manager',
  worker: 'Worker (Staff)',
  accountant: 'Accountant / Client (read-only)',
};

export const ROLE_VIEWS = {
  owner: ['dashboard', 'billing', 'inventory', 'customers', 'suppliers', 'supplierLedger', 'purchaseEntry', 'quotations', 'returns', 'expenses', 'cashbook', 'reports', 'team', 'plans', 'referrals', 'settings', 'deliveries', 'onlineOrders', 'attendance', 'payroll', 'crm'],
  manager: ['dashboard', 'billing', 'inventory', 'customers', 'suppliers', 'supplierLedger', 'purchaseEntry', 'quotations', 'returns', 'expenses', 'cashbook', 'reports', 'referrals', 'deliveries', 'onlineOrders', 'attendance', 'payroll', 'crm'],
  worker: ['dashboard', 'billing', 'inventory', 'customers', 'quotations'],
  accountant: ['dashboard', 'billing', 'customers', 'suppliers', 'supplierLedger', 'expenses', 'cashbook', 'reports', 'deliveries', 'onlineOrders', 'attendance', 'payroll', 'crm'],
};

export const canAccessView = (role, view, permissions = {}) => {
  if (view === 'khata') return role === 'owner' || (permissions.isActive !== false && (role === 'accountant' || permissions.canManageKhata === true));
  if (!(ROLE_VIEWS[role] || ROLE_VIEWS.worker).includes(view)) return false;
  if (role === 'owner') return true;
  if (permissions.isActive === false) return false;
  if (view === 'plans' || view === 'team' || view === 'settings') return false;
  if (view === 'reports') return Boolean(permissions.canViewReportsAndGst ?? role === 'accountant');
  if (['customers', 'suppliers', 'supplierLedger'].includes(view)) return Boolean(permissions.canManageKhata ?? role !== 'worker');
  if (view === 'purchaseEntry') return Boolean(permissions.canAddOrImportStock ?? role === 'manager');
  return true;
};
export const canManageStore = (role, permissions = {}) => role === 'owner' || (role === 'manager' && permissions.canManageKhata !== false);
export const canManageTeam = (role) => role === 'owner';
export const canEditInventory = (role, permissions = {}) => role === 'owner' || (['manager', 'worker'].includes(role) && permissions.canAddOrImportStock === true);
export const canManageBills = (role, permissions = {}) => role === 'owner' || (role === 'manager' ? permissions.canEditOrDeleteBill !== false : role === 'worker' && permissions.canEditOrDeleteBill === true);
export const isReadOnlyRole = (role) => role === 'accountant';

export const storeCollection = (storeId, name) => collection(db, 'stores', storeId, name);
export const storeDocument = (storeId, name, id) => doc(db, 'stores', storeId, name, id);
