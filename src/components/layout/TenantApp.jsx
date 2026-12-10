import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Home, Receipt, Package, Users, Truck, BarChart3, Crown, Settings, LogOut, Menu, X, Wifi, WifiOff, ShoppingCart, Gift, Monitor, Smartphone, RefreshCw, FileText, IndianRupee, BookOpen, ClipboardCheck, Wallet, Store, Search, Plus } from 'lucide-react';
import { checkAndroidUpdate, getAndroidUpdateState, subscribeAndroidUpdates } from '../../lib/androidUpdates';
import { checkForUpdates, getUpdateState } from '../../lib/otaUpdates';
import { BrandMark, Spinner, cn, lockBodyScroll } from '../ui';
import { useSubscriptionTimer } from '../../lib/plan';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { canAccessView, canEditInventory, canManageBills, canManageStore, ROLE_LABELS } from '../../lib/storeAccess';
import LegalDocuments from '../LegalDocuments';
import ErrorBoundary from '../ErrorBoundary';
import StoreSwitcher from './StoreSwitcher';
import BillingPOS from '../billing/BillingPOS';
import GlobalQuickSearch from '../GlobalQuickSearch';

const Dashboard = lazy(() => import('../Dashboard'));
const Inventory = lazy(() => import('../Inventory'));
const Customers = lazy(() => import('../Customers'));
const Khata = lazy(() => import('../Khata'));
const Suppliers = lazy(() => import('../Suppliers'));
const SupplierLedger = lazy(() => import('../SupplierLedger'));
const PurchaseEntry = lazy(() => import('../PurchaseEntry'));
const Reports = lazy(() => import('../Reports'));
const SubscriptionPlans = lazy(() => import('../SubscriptionPlans'));
const SettingsView = lazy(() => import('../SettingsView'));
const ReferralCenter = lazy(() => import('../ReferralCenter'));
const TeamAccess = lazy(() => import('../TeamAccess'));
const ProOperations = lazy(() => import('../ProOperations'));
const PhaseThree = lazy(() => import('../PhaseThree'));
const OfflineQueueStatus = lazy(() => import('./OfflineQueueStatus'));

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'billing', label: 'Billing / POS', icon: Receipt, short: 'Billing' },
  { id: 'inventory', label: 'Inventory', icon: Package, short: 'Stock' },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'khata', label: 'Khata / Udhaari', icon: Receipt },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'purchaseEntry', label: 'Purchase Entry', icon: ShoppingCart },
  { id: 'quotations', label: 'Quotations', icon: FileText },
  { id: 'returns', label: 'Returns', icon: Receipt },
  { id: 'expenses', label: 'Expenses', icon: IndianRupee },
  { id: 'cashbook', label: 'Daily Cashbook', icon: BookOpen },
  { id: 'deliveries', label: 'Deliveries', icon: Truck },
  { id: 'onlineOrders', label: 'Online Orders', icon: Store },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
  { id: 'payroll', label: 'Payroll', icon: Wallet },
  { id: 'crm', label: 'Customer Reminders', icon: Users },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'team', label: 'Staff / Team Management', icon: Users },
  { id: 'plans', label: 'Upgrade Plan', icon: Crown },
  { id: 'referrals', label: 'Referral rewards', icon: Gift },
  { id: 'settings', label: 'Settings', icon: Settings },
];
function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

function useVirtualKeyboardOpen() {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const focusViewportHeight = useRef(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    let blurTimer = 0;
    const visibleHeight = () => Math.min(window.innerHeight, viewport?.height ?? window.innerHeight);
    const measureBaseline = () => Math.max(window.innerHeight, viewport?.height ?? 0);
    const sync = () => {
      const focused = document.activeElement instanceof HTMLElement
        && document.activeElement.matches('input, textarea, select');
      if (!focused) {
        focusViewportHeight.current = measureBaseline();
        setKeyboardOpen(false);
        return;
      }
      if (!focusViewportHeight.current) focusViewportHeight.current = measureBaseline();
      setKeyboardOpen(focusViewportHeight.current - visibleHeight() > 140);
    };
    const onFocusIn = () => {
      focusViewportHeight.current = measureBaseline();
      sync();
    };
    const onFocusOut = () => {
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(sync, 180);
    };
    viewport?.addEventListener('resize', sync);
    viewport?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    sync();
    return () => {
      window.clearTimeout(blurTimer);
      viewport?.removeEventListener('resize', sync);
      viewport?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  return keyboardOpen;
}

function NavList({ path, go, onLogout, role, permissions, updateState, onCheckUpdate, nativeAndroid }) {
  const visibleNav = NAV.filter(({ id }) => canAccessView(role, id, permissions));
  return (
    <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Main">
      {visibleNav.map(({ id, label, icon: Icon }) => (
        <button key={id} onClick={() => go(id)} aria-current={path === id ? 'page' : undefined}
          className={cn('w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition',
            path === id ? 'bg-brand-gradient text-white shadow-glow' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white')}>
          <Icon size={18} /> {label}
        </button>
      ))}
      {nativeAndroid && <button type="button" onClick={onCheckUpdate} disabled={updateState.checking} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-60">
        <RefreshCw size={18} className={updateState.checking ? 'animate-spin' : ''} /> <span>App Update</span>
        {updateState.available && <span className="size-2 rounded-full bg-brand-green" aria-label="Update available" />}
        <span className="ml-auto text-xs text-slate-400">v{updateState.currentVersion}</span>
      </button>}
      <button onClick={onLogout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-300 hover:bg-red-500/10 mt-6">
        <LogOut size={18} /> Logout
      </button>
    </nav>
  );
}

export default function TenantApp({ user = {}, userData = {}, primaryOwner = false, activeStoreId = user?.storeId, onSwitchStore = () => {}, path = 'dashboard', setPath = () => {}, navigate = () => {}, showToast = () => {}, onLogout = () => {}, data = {}, showViewToggle = false, siteView = 'mobile', onSwitchSiteView = () => {}, onHideViewToggle = () => {}, onShowViewToggle = () => {} }) {
  const safeData = {
    ...data,
    bills: Array.isArray(data?.bills) ? data.bills : [],
    inventory: Array.isArray(data?.inventory) ? data.inventory : [],
    customers: Array.isArray(data?.customers) ? data.customers : [],
    suppliers: Array.isArray(data?.suppliers) ? data.suppliers : [],
    expenses: Array.isArray(data?.expenses) ? data.expenses : [],
    cashbook: Array.isArray(data?.cashbook) ? data.cashbook : [],
    returns: Array.isArray(data?.returns) ? data.returns : [],
    quotations: Array.isArray(data?.quotations) ? data.quotations : [],
  supplierTransactions: Array.isArray(data?.supplierTransactions) ? data.supplierTransactions : [],
  customerTransactions: Array.isArray(data?.customerTransactions) ? data.customerTransactions : [],
  };
  const [drawer, setDrawer] = useState(false);
  const [wideViewport, setWideViewport] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(false);
  const [editBill, setEditBill] = useState(null);
  const [activeSupplier, setActiveSupplier] = useState(null);
  const [inventoryBarcode, setInventoryBarcode] = useState('');
  const [broadcast, setBroadcast] = useState(null);
  const [dismissedBroadcast, setDismissedBroadcast] = useState('');
  const nativeApp = Capacitor.isNativePlatform();
  const nativeAndroid = nativeApp && Capacitor.getPlatform() === 'android';
  const [updateState, setUpdateState] = useState(getAndroidUpdateState());
  const keyboardOpen = useVirtualKeyboardOpen();
  const previewLoginAnimation = () => window.dispatchEvent(new CustomEvent('mediveu:preview-login-splash'));
  useEffect(() => nativeAndroid ? subscribeAndroidUpdates(setUpdateState) : undefined, [nativeAndroid]);
  const onCheckUpdate = async () => {
    if (!nativeAndroid) return;
    setDrawer(false);
    try {
      const [, result] = await Promise.all([checkForUpdates(), checkAndroidUpdate({ manual: true })]);
      const otaVersion = getUpdateState().availableVersion;
      if (result.error) showToast(result.error, 'error');
      else if (result.available || otaVersion) showToast(`Update available: v${result.latestVersionName || otaVersion}`);
      else showToast(`You are on the latest version v${result.currentVersion}.`);
    } catch (error) {
      console.warn('[Updates] Manual update check failed.', error);
      showToast('Could not check for updates. Please try again.', 'error');
    }
  };

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'admin', 'broadcast'))
      .then((snapshot) => {
        if (!active) return;
        const data = snapshot.data();
        setBroadcast(snapshot.exists() && data?.enabled ? data : null);
      })
      .catch((error) => console.warn('Announcement could not be loaded:', error));
    return () => { active = false; };
  }, []);
  const online = useOnline();
  const role = user?.role || 'worker';
  const permissions = user?.permissions || {};
  const { plan, timeLeft, isUrgent } = useSubscriptionTimer(userData || {}, role === 'owner', 60000);
  const ViewIcon = siteView === 'mobile' ? Monitor : Smartphone;

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('importBill') && canAccessView(role, 'inventory', permissions)) setPath('inventory');
  }, [role, setPath]);

  useEffect(() => {
    if (!['privacy', 'terms'].includes(path) && !canAccessView(role, path, permissions)) setPath('dashboard');
  }, [role, path, setPath]);

  const go = (id, extra) => {
    if (!['privacy', 'terms'].includes(id) && !canAccessView(role, id, permissions)) return;
    if (id === 'billing') setEditBill(extra || null);
    if (id === 'inventory') setInventoryBarcode(extra?.barcode || '');
    else setInventoryBarcode('');
    if (id === 'purchaseEntry' || id === 'supplierLedger') setActiveSupplier(extra || null);
    setPath(id);
    setDrawer(false);
    window.scrollTo(0, 0);
  };

  const storeName = userData?.settings?.general?.storeName || userData?.name || 'My Store';

  useEffect(() => {
    const onHardwareBack = (event) => {
      if (drawer) {
        event.preventDefault();
        setDrawer(false);
      }
    };
    window.addEventListener('mediveu:back', onHardwareBack);
    return () => window.removeEventListener('mediveu:back', onHardwareBack);
  }, [drawer]);

  useEffect(() => {
    if (!drawer) return undefined;
    const releaseScrollLock = lockBodyScroll();
    const closeOnEscape = (event) => { if (event.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [drawer]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const updateViewport = (event) => {
      setWideViewport(event.matches);
      if (event.matches) setDrawer(false);
    };
    setWideViewport(media.matches);
    media.addEventListener('change', updateViewport);
    return () => media.removeEventListener('change', updateViewport);
  }, []);

  const toggleNavigation = () => {
    if (wideViewport) setDesktopSidebarOpen((open) => !open);
    else setDrawer(true);
  };

  const page = (() => {
    switch (canAccessView(role, path, permissions) ? path : 'dashboard') {
      case 'billing': return <BillingPOS user={user} userData={userData} editBill={editBill} onOpenBill={setEditBill} onClearEdit={() => setEditBill(null)} showToast={showToast} bills={safeData.bills} inventory={safeData.inventory} customers={safeData.customers} navigate={go} keyboardOpen={keyboardOpen} />;
      case 'inventory': return <Inventory user={user} storeType={userData?.storeType} showToast={showToast} canEdit={canEditInventory(role, permissions)} canDeleteOrAdjust={role === 'owner' || permissions.canDeleteOrAdjustStock === true} canViewPurchaseRateAndProfit={role === 'owner' || permissions.canViewPurchaseRateAndProfit === true} initialBarcode={inventoryBarcode} />;
      case 'customers': return <Customers user={user} showToast={showToast} canEdit={role === 'owner' || permissions.canManageKhata === true} canManageBills={canManageBills(role, permissions)} />;
      case 'khata': return <Khata user={user} storeName={storeName} canEdit={role === 'owner' || permissions.canManageKhata === true} showToast={showToast} />;
      case 'suppliers': return <Suppliers user={user} onNavigate={go} showToast={showToast} canEdit={role === 'owner' || permissions.canManageKhata === true} />;
      case 'supplierLedger': return <SupplierLedger user={user} supplier={activeSupplier} onBack={() => go('suppliers')} showToast={showToast} canEdit={role === 'owner' || permissions.canManageKhata === true} />;
      case 'purchaseEntry': return <PurchaseEntry user={user} storeType={userData?.storeType} preSelectedSupplier={activeSupplier} onNavigate={go} showToast={showToast} canEdit={role === 'owner' || permissions.canAddOrImportStock === true} canDeleteOrAdjust={role === 'owner' || permissions.canDeleteOrAdjustStock === true} canViewPurchaseRateAndProfit={role === 'owner' || permissions.canViewPurchaseRateAndProfit === true} canManageKhata={role === 'owner' || permissions.canManageKhata === true} />;
      case 'deliveries':
      case 'onlineOrders':
      case 'attendance':
      case 'payroll':
      case 'crm': return <PhaseThree section={path} activeStoreId={activeStoreId} role={role} user={user} inventory={safeData.inventory} bills={safeData.bills} customers={safeData.customers} showToast={showToast} />;
      case 'expenses':
      case 'cashbook':
      case 'returns':
      case 'quotations': return <ProOperations initialSection={path} navigate={go} user={{ ...user, storeId: activeStoreId || user.storeId, role }} settings={userData?.settings || {}} data={safeData} showToast={showToast} />;
      case 'reports': return <Reports data={{ ...safeData, medicines: safeData.inventory }} storeId={user?.storeId} userId={user?.uid} role={role} canViewReportsAndGst={role === 'owner' || role === 'accountant' || permissions.canViewReportsAndGst === true} staff={data.members || []} onOpenBill={(bill) => go('billing', bill)} />;
      case 'plans': return <SubscriptionPlans user={user} userData={userData} showToast={showToast} navigate={(v, p) => (v === 'public' ? navigate(v, p) : go(p === 'pos' ? 'billing' : p || 'dashboard'))} />;
      case 'referrals': return <ReferralCenter user={user} userData={userData} showToast={showToast} />;
      case 'team': return <TeamAccess user={user} showToast={showToast} />;
      case 'settings': return <SettingsView user={user} userData={userData} data={safeData} showToast={showToast} navigate={go} previewLoginAnimation={previewLoginAnimation} />;
      case 'privacy': return <LegalDocuments type="privacy" embedded onBack={(next) => go(next || 'settings')} />;
      case 'terms': return <LegalDocuments type="terms" embedded onBack={(next) => go(next || 'settings')} />;
      default: return <Dashboard userData={userData} data={safeData} go={go} canViewReportsAndGst={role === 'owner' || role === 'accountant' || permissions.canViewReportsAndGst === true} />;
    }
  })();

  return (
    <div className={cn('flex min-h-[100svh] w-full bg-ink-950', keyboardOpen && 'virtual-keyboard-open', wideViewport && desktopSidebarOpen && 'desktop-sidebar-open')}>
      <aside id="primary-sidebar" className={cn('hidden w-64 shrink-0 flex-col border-r border-white/[0.07] bg-ink-900/70 no-print', desktopSidebarOpen && 'lg:flex')}>
        <div className="sidebar-header min-h-16 px-4 flex items-center justify-between border-b border-white/[0.07]"><BrandMark size="sm" /><button type="button" onClick={() => setDesktopSidebarOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close menu"><X size={18} /></button></div>
        <NavList path={path} go={go} onLogout={onLogout} role={role} permissions={permissions} updateState={updateState} onCheckUpdate={onCheckUpdate} nativeAndroid={nativeAndroid} />
        <div className="p-4 border-t border-white/[0.07] text-xs text-slate-500">
          <div className="text-slate-300 font-semibold truncate">{storeName}</div>
          <div className="truncate">{user.email}</div>
          <span className="mt-2 inline-flex rounded-full border border-brand-sky/25 bg-brand-sky/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-brand-sky">{ROLE_LABELS[role] || ROLE_LABELS.worker}</span>
              {nativeApp && <button type="button" aria-pressed={showViewToggle} onClick={() => { (showViewToggle ? onHideViewToggle : onShowViewToggle)(); setDrawer(false); }} className="mt-3 block text-xs font-semibold text-slate-300 hover:text-white">{showViewToggle ? 'Hide view switcher' : 'Show view switcher'}</button>}
        </div>
      </aside>

      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50 no-print" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} aria-label="Close menu" />
          <div className="sidebar-drawer absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-ink-900 border-r border-white/10 flex flex-col">
            <div className="drawer-header h-16 px-4 flex items-center justify-between border-b border-white/10">
              <BrandMark size="sm" />
              <button onClick={() => setDrawer(false)} className="p-2 text-slate-400" aria-label="Close menu"><X size={20} /></button>
            </div>
            <NavList path={path} go={go} onLogout={onLogout} role={role} permissions={permissions} updateState={updateState} onCheckUpdate={onCheckUpdate} nativeAndroid={nativeAndroid} />
            <div className="border-t border-white/10 p-4 text-xs text-slate-400">
              <div className="truncate font-semibold text-white">{storeName}</div>
              <div className="mt-1 truncate">{user.email}</div>
              <span className="mt-2 inline-flex rounded-full border border-brand-sky/25 bg-brand-sky/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-brand-sky">{ROLE_LABELS[role] || ROLE_LABELS.worker}</span>
              {nativeApp && <button type="button" aria-pressed={showViewToggle} onClick={() => { (showViewToggle ? onHideViewToggle : onShowViewToggle)(); setDrawer(false); }} className="mt-3 block text-xs font-semibold text-slate-300 hover:text-white">{showViewToggle ? 'Hide view switcher' : 'Show view switcher'}</button>}
            </div>
          </div>
        </div>
      )}

      <div className="flex min-h-[100svh] min-w-0 flex-1 flex-col">
        <header className="tenant-header shrink-0 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:flex-nowrap sm:px-4 sm:py-0 md:px-6 border-b border-white/[0.07] bg-ink-950/80 backdrop-blur no-print">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button type="button" onClick={toggleNavigation} className="p-2 -ml-2 rounded-lg text-slate-300 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky" aria-label="Toggle navigation menu" aria-expanded={wideViewport ? desktopSidebarOpen : drawer}>
              <Menu size={22} aria-hidden="true" />
            </button>
            <div className="lg:hidden"><BrandMark size="sm" /></div>
            <div className="hidden lg:block min-w-0">
              <div className="text-sm font-semibold text-white truncate">{NAV.find((n) => n.id === path)?.label || 'Dashboard'}</div>
              <div className="text-xs text-slate-500 truncate">{storeName}</div>
            </div>
          </div>
          <div className="ml-auto flex w-full min-w-0 items-center justify-between gap-1.5 sm:w-auto sm:justify-end sm:gap-2">
            {primaryOwner ? <StoreSwitcher user={user} activeStoreId={user.storeId} onSwitchStore={onSwitchStore} showToast={showToast} /> : <span className="max-w-32 truncate text-sm text-slate-300" title={storeName}>{storeName}</span>}
            {nativeApp && showViewToggle && (
              <div className="view-mode-toggle view-mode-toggle-tenant no-print hidden sm:flex">
                <button className="view-mode-toggle-action" type="button" onClick={onSwitchSiteView}
                  aria-label={`Switch to ${siteView === 'mobile' ? 'Desktop Site View' : 'Mobile View'}`} title={`Switch to ${siteView === 'mobile' ? 'Desktop Site View' : 'Mobile View'}`}>
                  <ViewIcon size={16} aria-hidden="true" />
                  <span className="hidden md:inline">{siteView === 'mobile' ? 'Desktop Site View' : 'Mobile View'}</span>
                </button>
                <button className="view-mode-toggle-dismiss" type="button" onClick={onHideViewToggle} aria-label="Hide view toggle" title="Hide view toggle"><X size={15} aria-hidden="true" /></button>
              </div>
            )}
            <GlobalQuickSearch data={safeData} go={go} />
            <span className={cn('inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full border sm:gap-1.5 sm:px-2.5 sm:text-xs',
              online ? 'text-brand-green border-brand-green/30 bg-brand-green/10' : 'text-amber-300 border-amber-400/30 bg-amber-400/10')} role="status" aria-live="polite" aria-label={online ? 'Online and synced' : 'Offline mode; changes sync when online'}>
              {online ? <Wifi size={13} /> : <WifiOff size={13} />} <span className="hidden sm:inline">{online ? 'Online · Synced' : 'Offline Mode'}</span>
            </span>
            <Suspense fallback={null}><OfflineQueueStatus storeId={activeStoreId || user.storeId} /></Suspense>
            <span className="hidden sm:inline-flex rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-300">{ROLE_LABELS[role] || ROLE_LABELS.worker}</span>
            {role === 'owner' && <button onClick={() => go('plans')} className={cn('hidden max-w-[5.25rem] truncate whitespace-nowrap text-xs font-semibold px-2 py-1 rounded-full border sm:inline-flex sm:max-w-none sm:px-2.5',
              isUrgent || timeLeft.isExpired ? 'text-red-300 border-red-500/40 bg-red-500/10' : 'text-slate-300 border-white/10 bg-white/[0.04]')}>
              {timeLeft.isExpired ? 'Plan expired' : `${plan.replace('7 Days Free Trial', 'Trial')} · ${timeLeft.days}d`}
            </button>}
          </div>
        </header>
        {!online && (
          <div className="shrink-0 border-b border-amber-300/15 bg-amber-300/[0.07] px-4 py-2 text-center text-xs font-medium text-amber-100 sm:text-sm no-print" role="status" aria-live="polite">
            Offline Mode — Changes will sync automatically when online
          </div>
        )}
        {broadcast && dismissedBroadcast !== broadcast.updatedAt?.toMillis?.() && (
          <section className={`relative shrink-0 border-b px-4 py-3 pr-12 ${broadcast.type === 'offer' ? 'border-amber-300/20 bg-amber-300/[0.08]' : broadcast.type === 'update' ? 'border-sky-300/20 bg-sky-300/[0.08]' : 'border-brand-sky/20 bg-brand-sky/[0.08]'}`} role="status" aria-live="polite">
            <p className="text-sm font-semibold text-white">{broadcast.title}</p>
            <p className="mt-0.5 text-xs text-slate-300">{broadcast.message}</p>
            <button type="button" aria-label="Dismiss announcement" onClick={() => setDismissedBroadcast(broadcast.updatedAt?.toMillis?.() || 'dismissed')} className="absolute right-3 top-3 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X size={16}/></button>
          </section>
        )}
        <main id="main-scroll" className="min-w-0 flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:p-6 md:pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
          <ErrorBoundary variant="section" resetKey={`${activeStoreId || user.storeId}:${path}`}>
            <Suspense fallback={<div className="py-24 flex justify-center"><Spinner /></div>}>{page}</Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {path === 'dashboard' && role !== 'accountant' && permissions.canCreateBill !== false && <button type="button" onClick={() => go('billing')} className="counter-quick-bill sm:hidden"><Plus size={17} aria-hidden="true" /> New Bill</button>}

    </div>
  );
}
