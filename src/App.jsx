import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Monitor, Smartphone, X } from 'lucide-react';
import { collection, doc, getDoc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { StatusBar } from '@capacitor/status-bar';
import { auth, db, firebaseConfigError } from './firebase';
import { storeCollection, storeDocument } from './lib/storeAccess';
import { setupStoreForUser } from './lib/storeSetup';
import { describeSetupError } from './lib/setupError';
import { readableFirebaseError } from './lib/firebaseError';
import { persistentStore, sessionStore } from './lib/sessionStore';
import { consumeFreshLogin, isCinematicLoginEnabled, shouldShowLoginSplash } from './lib/loginSplash';
import PremiumLoginSplash from './components/PremiumLoginSplash';
import { isPlanBlocked } from './lib/plan';
import { resolveStoreEntitlement } from './lib/entitlement';
import { permissionsFor } from './lib/permissions';
import { apiUrl, parseApiResponse } from './lib/api';
import { Toast } from './components/ui';
import MediveuFusionLoader from './components/MediveuFusionLoader';
import TenantApp from './components/layout/TenantApp';
import PublicSite from './components/public/PublicSite';
import OnlineStore from './components/public/OnlineStore';
import StoreSetupError from './components/StoreSetupError';
import { ApkUpdateModal } from './components/UpdatePrompt';
import AndroidUpdateModal from './components/AndroidUpdateModal';
import { initializeAndroidUpdates } from './lib/androidUpdates';
import { initializeOtaUpdates } from './lib/otaUpdates';

const PromotionHub = lazy(() => import('./components/PromotionHub'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const AdminLogin = lazy(() => import('./components/AdminLogin'));
const SubscriptionPlans = lazy(() => import('./components/SubscriptionPlans'));

const isAdminRoute = () => window.location.pathname.startsWith('/admin') || window.location.hash.includes('admin');
const docsOf = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

if (typeof window !== 'undefined') {
  const referralCode = new URLSearchParams(window.location.search).get('ref')?.trim();
  if (referralCode) persistentStore.setItem('pendingReferralCode', referralCode.toUpperCase());
}

function clearStoreSelectionCache() {
  for (const storageName of ['localStorage', 'sessionStorage']) {
    try {
      const storage = window[storageName];
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (/^(activeStoreId|selectedStoreId)$/i.test(key || '') || key === 'mediveu-store-session') storage.removeItem(key);
      }
    } catch {
      continue;
    }
  }
  persistentStore.removeItem('mediveu-store-session');
  sessionStore.removeItem('mediveu-store-session');
}

function FullScreenLoader() {
  return <MediveuFusionLoader showSkip={false} label="Loading your store" />;
}

function AuthenticatedApp() {
  const lastAuthUidRef = useRef(null);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authObserverError, setAuthObserverError] = useState('');
  const [view, setView] = useState(isAdminRoute() ? 'admin' : 'public');
  const [path, setPath] = useState('home');
  const [toast, setToast] = useState(null);
  const [siteView, setSiteView] = useState(() => Capacitor.isNativePlatform() && sessionStore.getItem('mediveu-site-view') === 'desktop' ? 'desktop' : 'mobile');
  const [showLoginSplash, setShowLoginSplash] = useState(false);
  const [loginSplashElapsed, setLoginSplashElapsed] = useState(false);
  const finishLoginSplash = useCallback(() => setLoginSplashElapsed(true), []);
  const [showViewToggle, setShowViewToggle] = useState(() => {
    const preference = persistentStore.getItem('mediveu-view-toggle');
    if (preference !== null) return preference !== 'hidden';
    const legacyPreference = sessionStore.getItem('mediveu-view-toggle');
    if (legacyPreference === 'hidden') persistentStore.setItem('mediveu-view-toggle', 'hidden');
    return legacyPreference !== 'hidden';
  });

  const [userDoc, setUserDoc] = useState(null);
  const [storeData, setStoreData] = useState(null);
  const [primaryStore, setPrimaryStore] = useState(null);
  const [selectedStoreId, setSelectedStoreId] = useState(null);
  const [entitlement, setEntitlement] = useState(undefined);
  const [accessClock, setAccessClock] = useState(() => Date.now());
  const [membership, setMembership] = useState(null);
  const [accessBlocked, setAccessBlocked] = useState('');
  const [storeSetupError, setStoreSetupError] = useState(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [setupRunning, setSetupRunning] = useState(false);
  const [settings, setSettings] = useState({});
  const [inventory, setInventory] = useState([]);
  const [bills, setBills] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [cashbook, setCashbook] = useState([]);
  const [returns, setReturns] = useState([]);
  const [quotations, setQuotations] = useState([]);
  const [supplierTransactions, setSupplierTransactions] = useState([]);
  const [customerTransactions, setCustomerTransactions] = useState([]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return undefined;
    let active = true;
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      if (!active) return;
      return Promise.all(registrations.map((registration) => registration.unregister()));
    }).catch((error) => console.warn('Native WebView service workers could not be disabled:', error));
    void ('caches' in window ? window.caches.keys() : Promise.resolve([])).then((names) => Promise.all(
      names.filter((name) => /^workbox-(precache|runtime)-/i.test(name)).map((name) => window.caches.delete(name)),
    )).catch((error) => console.warn('Stale native WebView caches could not be cleared:', error));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    Promise.all([
      StatusBar.setOverlaysWebView({ overlay: false }),
      StatusBar.setBackgroundColor({ color: '#0b1220' }),
      StatusBar.setStyle({ style: 'LIGHT' }),
    ]).catch((error) => {
      console.warn('Native status bar configuration could not be applied:', error);
    });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setAccessClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const showToast = useCallback((message, type = 'success') => setToast({ message, type, key: Date.now() }), []);
  const closeToast = useCallback(() => setToast(null), []);

  useLayoutEffect(() => {
    const viewport = document.querySelector('meta[name="viewport"]');
    if (!viewport) return;
    const screenWidth = window.screen?.width || window.innerWidth;
    const desktopScale = Math.max(0.25, Math.min(1, screenWidth / 1024));
    const initialScale = siteView === 'desktop' ? desktopScale : 1;
    const zoomOptions = `initial-scale=${initialScale}, minimum-scale=0.25, maximum-scale=5, user-scalable=yes, viewport-fit=cover`;
    viewport.content = siteView === 'desktop'
      ? `width=1024, ${zoomOptions}`
      : `width=device-width, ${zoomOptions}`;
    document.documentElement.classList.toggle('site-view-desktop', siteView === 'desktop');
    document.documentElement.classList.toggle('native-platform', Capacitor.isNativePlatform());
    sessionStore.setItem('mediveu-site-view', siteView);
  }, [siteView]);

  useEffect(() => {
    const preview = () => {
      if (!isCinematicLoginEnabled(persistentStore)) return;
      setLoginSplashElapsed(false);
      setShowLoginSplash(true);
    };
    window.addEventListener('mediveu:preview-login-splash', preview);
    return () => window.removeEventListener('mediveu:preview-login-splash', preview);
  }, []);

  useEffect(() => {
    const onPop = () => setView(isAdminRoute() ? 'admin' : (auth.currentUser ? 'tenant' : 'public'));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => onAuthStateChanged(auth, (u) => {
    const nextUid = u?.uid || null;
    if (lastAuthUidRef.current !== nextUid) {
      setLoginSplashElapsed(false);
      if (nextUid) {
        const freshLogin = consumeFreshLogin(sessionStore);
        setShowLoginSplash(shouldShowLoginSplash({ freshLogin, enabled: isCinematicLoginEnabled(persistentStore) }));
      } else {
        setShowLoginSplash(false);
      }
      clearStoreSelectionCache();
      setUserDoc(null);
      setStoreData(null);
      setPrimaryStore(null);
      setSelectedStoreId(null);
      setEntitlement(undefined);
      setMembership(null);
      setAccessBlocked('');
      setStoreSetupError(null);
      setSettings({});
      setInventory([]);
      setBills([]);
      setCustomers([]);
      setSuppliers([]);
      setExpenses([]); setCashbook([]); setReturns([]); setQuotations([]); setSupplierTransactions([]); setCustomerTransactions([]);
    }
    lastAuthUidRef.current = nextUid;
    setUser(u);
    setAuthObserverError('');
    setAuthReady(true);
    if (isAdminRoute()) return;
    if (u) {
      u.getIdToken().then((token) => fetch('/api/usage/active', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).catch((error) => console.warn('Activity heartbeat could not be recorded:', error));
      setView('tenant');
      setPath((p) => (['home', 'features', 'pricing', 'contact', 'login', 'register'].includes(p) ? 'dashboard' : p));
    } else {
      setView('public');
    }
  }, (error) => {
    console.error('Authentication state observer failed', error);
    setAuthObserverError(readableFirebaseError(error, 'Your sign-in state could not be verified. Reload the app and try again.'));
    setAuthReady(true);
  }), []);

  useEffect(() => {
    if (!user || view !== 'tenant') return undefined;
    let active = true;
    const unsubs = [];
    const onErr = (label) => (error) => {
      console.error(`Listener ${label} failed`, error);
      if (!active) return;
      const described = describeSetupError(error);
      setStoreSetupError({ ...described, title: `Could not load ${label}`, retryable: true });
    };

    const accessError = (error, message) => {
      const described = describeSetupError(error);
      return { ...described, title: 'Store access unavailable', message: message || described.message, retryable: true };
    };

    const bootstrap = async () => {
      setMembership(null);
      setStoreData(null);
      setPrimaryStore(null);
      setEntitlement(undefined);
      setSelectedStoreId(null);
      setSettings({}); setInventory([]); setBills([]); setCustomers([]); setSuppliers([]); setExpenses([]); setCashbook([]); setReturns([]); setQuotations([]); setSupplierTransactions([]); setCustomerTransactions([]);
      setAccessBlocked('');
      setStoreSetupError(null);
      setSetupRunning(true);
      try {
        let registration = {};
        try {
          registration = JSON.parse(sessionStore.getItem('mediveu-registration') || '{}');
        } catch {
          registration = {};
        }
        let legacyReferral = {};
        try {
          legacyReferral = JSON.parse(sessionStore.getItem('mediveu-owner-referral-code') || '{}');
        } catch {
          legacyReferral = {};
        }
        const pendingReferralCode = persistentStore.getItem('pendingReferralCode')
          || (legacyReferral.email === String(user.email || '').toLowerCase() ? legacyReferral.code : '')
          || registration.referralCode
          || '';
        registration = { ...registration, referralCode: pendingReferralCode };
        let context;
        let cachedStoreSession = null;
        try {
          cachedStoreSession = JSON.parse(persistentStore.getItem('mediveu-store-session') || 'null');
        } catch {
          cachedStoreSession = null;
        }

        if (!navigator.onLine && cachedStoreSession?.uid === user.uid && cachedStoreSession.storeId) {
          context = { storeId: cachedStoreSession.storeId, role: cachedStoreSession.role || 'worker' };
          setMembership({ status: 'active', role: context.role });
        } else {
          context = await setupStoreForUser(user, {
            invitationCode: registration.invitationCode || '',
            storeName: registration.storeName || '',
            storeType: registration.storeType || 'pharmacy',
            phone: registration.phone || '',
          });
          if (context?.storeId) {
            persistentStore.setItem('mediveu-store-session', JSON.stringify({
              uid: user.uid,
              storeId: context.storeId,
              role: context.role || 'worker',
            }));
            if (context.role === 'owner') {
              void user.getIdToken().then((token) => fetch('/api/email?action=welcome', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
              })).catch(() => {});
            }
          }
        }
        if (!active) return;
        if (!context?.storeId) throw Object.assign(new Error('Client-side store setup returned no store.'), { code: 'failed-precondition' });
        if (context.role === 'owner') {
          try {
            const token = await user.getIdToken();
            const trialResponse = await fetch(apiUrl('/api/referral-dashboard'), {
              method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'ensure-trial' }),
            }).catch(() => null);
            if (!trialResponse?.ok) console.warn('Trial verification is unavailable.');
            const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
            const referralCode = String(pendingReferralCode || '').trim();
            if (referralCode) {
              const response = await fetch(apiUrl('/api/referral-dashboard'), {
                method: 'POST',
                headers,
                body: JSON.stringify({ action: 'attribute', referralCode }),
              });
              const result = await parseApiResponse(response, 'Referral attribution returned an invalid response.');
              if (!response.ok) throw new Error(result.error || 'Referral attribution could not be recorded.');
              persistentStore.removeItem('pendingReferralCode');
              sessionStore.removeItem('mediveu-owner-referral-code');
            }
          } catch (error) {
            console.warn('Referral attribution could not be completed yet:', error?.message || error);
          }
        }
        sessionStore.removeItem('mediveu-registration');
        setStoreSetupError(null);
        const profileSnapshot = await getDoc(doc(db, 'users', user.uid));
        const profile = profileSnapshot.exists() ? profileSnapshot.data() : {};
        const isPrimaryOwner = context.role === 'owner' && context.storeId === user.uid;
        const storeId = isPrimaryOwner ? (profile.activeStoreId || context.storeId) : context.storeId;
        const selectedSnapshot = await getDoc(doc(db, 'stores', storeId));
        if (!selectedSnapshot.exists() || (isPrimaryOwner && (selectedSnapshot.get('ownerUid') !== user.uid || (storeId !== user.uid && selectedSnapshot.get('parentStoreId') !== user.uid)))) {
          throw Object.assign(new Error('The selected store could not be verified.'), { code: 'permission-denied' });
        }
        if (!active) return;
        setSelectedStoreId(storeId);
        const entitlementStoreId = isPrimaryOwner ? user.uid : context.storeId;

        unsubs.push(onSnapshot(doc(db, 'users', user.uid), (snapshot) => setUserDoc(snapshot.exists() ? snapshot.data() : {}), onErr('account')));
        unsubs.push(onSnapshot(storeDocument(storeId, 'members', user.uid), (snapshot) => {
          if (!active) return;
          const member = snapshot.data();
          if (member?.status === 'active' && ['owner','manager','worker','accountant'].includes(member.role)) {
            setMembership(member);
            const staffPermissions = permissionsFor(member);
            if (member.role !== 'owner' && !staffPermissions.isActive) setAccessBlocked('disabled');
            else setAccessBlocked('');
          } else { setMembership(null); setAccessBlocked(''); setStoreSetupError(accessError(null, 'Your store membership is not active. Contact the store owner.')); }
        }, (error) => {
          console.error('Membership listener failed', error);
          if (active) { setMembership(null); setStoreSetupError(accessError(error)); }
        }));
        unsubs.push(onSnapshot(doc(db, 'stores', storeId), (snapshot) => setStoreData(snapshot.exists() ? snapshot.data() : null), onErr('store')));
        unsubs.push(onSnapshot(doc(db, 'stores', entitlementStoreId), (snapshot) => setPrimaryStore(snapshot.exists() ? snapshot.data() : null), onErr('primary store')));
        unsubs.push(onSnapshot(doc(db, 'storeEntitlements', entitlementStoreId), (snapshot) => setEntitlement(snapshot.exists() ? snapshot.data() : null), onErr('plan verification')));
      } catch (error) {
        const described = describeSetupError(error);
        console.error('Store setup failed', { code: described.code, details: error?.details, message: error?.message });
        if (active) setStoreSetupError(described);
      } finally {
        if (active) setSetupRunning(false);
      }
    };

    bootstrap();
    return () => { active = false; unsubs.forEach((unsubscribe) => unsubscribe()); };
  }, [user?.uid, view, bootstrapAttempt]);

  const effectiveEntitlement = useMemo(() => resolveStoreEntitlement(entitlement, primaryStore, primaryStore?.ownerUid === user?.uid ? userDoc : null, primaryStore?.ownerUid, accessClock), [entitlement, primaryStore, userDoc, user?.uid, accessClock]);
  const accessAllowed = Boolean(accessClock && storeData?.ownerUid && primaryStore?.ownerUid === storeData.ownerUid && effectiveEntitlement?.ownerUid === storeData.ownerUid && membership && !accessBlocked && primaryStore.status !== 'Suspended' && !isPlanBlocked({ status: storeData.status, entitlement: effectiveEntitlement }));
  const tenantWorkspaceReady = Boolean(view === 'tenant' && user && (storeSetupError || accessBlocked || (userDoc && membership && storeData && primaryStore && entitlement !== undefined)));
  useEffect(() => {
    if (showLoginSplash && loginSplashElapsed && tenantWorkspaceReady) setShowLoginSplash(false);
  }, [showLoginSplash, loginSplashElapsed, tenantWorkspaceReady]);
  // Depend on role and permission values instead of the membership object, which is replaced
  // on every membership snapshot and would otherwise tear down and re-open every listener.
  const membershipRole = membership?.role;
  const membershipPermissionsKey = JSON.stringify(membership?.permissions ?? {});

  useEffect(() => {
    const storeId = selectedStoreId;
    if (!user || view !== 'tenant' || !storeId || !accessAllowed) {
      setSettings({}); setInventory([]); setBills([]); setCustomers([]); setSuppliers([]); setExpenses([]); setCashbook([]); setReturns([]); setQuotations([]); setSupplierTransactions([]); setCustomerTransactions([]);
      return undefined;
    }
    // A failed secondary listener must not replace the whole workspace; the last good data
    // stays on screen and the failure is logged for diagnosis.
    const onError = (label) => (error) => {
      console.warn(`Listener ${label} failed`, error?.code || error?.message);
    };
    const unsubscribers = [
      onSnapshot(storeCollection(storeId, 'settings'), (snapshot) => {
        const next = {}; snapshot.docs.forEach((entry) => { next[entry.id] = entry.data(); }); setSettings(next);
      }, onError('settings')),
      onSnapshot(storeCollection(storeId, 'inventory'), (snapshot) => setInventory(docsOf(snapshot)), onError('inventory')),
      onSnapshot(membership.role === 'worker' ? query(storeCollection(storeId, 'bills'), where('createdBy', '==', user.uid)) : storeCollection(storeId, 'bills'), (snapshot) => setBills(docsOf(snapshot)), onError('bills')),
    ];
    const permissions = permissionsFor(membership);
    if (membership.role === 'owner' || membership.role === 'accountant' || permissions.canManageKhata) {
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'customers'), (snapshot) => setCustomers(docsOf(snapshot)), onError('customers')));
    }
    if (['owner', 'manager', 'accountant'].includes(membership.role)) {
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'expenses'), (snapshot) => setExpenses(docsOf(snapshot)), onError('expenses')));
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'cashbook'), (snapshot) => setCashbook(docsOf(snapshot)), onError('cashbook')));
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'supplier_transactions'), (snapshot) => setSupplierTransactions(docsOf(snapshot)), onError('supplier transactions')));
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'transactions'), (snapshot) => setCustomerTransactions(docsOf(snapshot)), onError('customer transactions')));
      unsubscribers.push(onSnapshot(storeCollection(storeId, 'returns'), (snapshot) => setReturns(docsOf(snapshot)), onError('returns')));
    } else { setExpenses([]); setCashbook([]); setReturns([]); setSupplierTransactions([]); setCustomerTransactions([]); }
    unsubscribers.push(onSnapshot(storeCollection(storeId, 'quotations'), (snapshot) => setQuotations(docsOf(snapshot)), onError('quotations')));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [user?.uid, view, selectedStoreId, membershipRole, membershipPermissionsKey, accessAllowed]);

  const navigate = useCallback((nextView, nextPath) => {
    const v = nextView === 'app' ? 'tenant' : nextView;
    setView(v);
    if (nextPath) setPath(nextPath === 'pos' ? 'billing' : nextPath);
    const url = v === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== url) window.history.pushState({}, '', url);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    let active = true;
    let listener;
    let lastBackAt = 0;
    CapacitorApp.addListener('backButton', () => {
      const backEvent = new Event('mediveu:back', { cancelable: true });
      window.dispatchEvent(backEvent);
      if (backEvent.defaultPrevented) return;
      if (view === 'tenant' && path !== 'dashboard') {
        navigate('tenant', 'dashboard');
        return;
      }
      const now = Date.now();
      if (now - lastBackAt < 2000) {
        CapacitorApp.exitApp();
        return;
      }
      lastBackAt = now;
      showToast('Press back again to exit', 'info');
    }).then((handle) => {
      listener = handle;
      if (!active) handle.remove();
    });
    return () => {
      active = false;
      listener?.remove();
    };
  }, [navigate, path, showToast, view]);

  const handleCreateOwnStore = useCallback(async () => {
    if (!user || setupRunning) return;
    setSetupRunning(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(apiUrl('/api/referral-dashboard'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-own-store',
          storeName: user.displayName || user.email?.split('@')[0] || 'My Store',
        }),
      });
      const result = await parseApiResponse(response, 'Store provisioning returned an invalid response.');
      if (!response.ok) throw new Error(result.error || 'Your store could not be created.');
      clearStoreSelectionCache();
      setStoreSetupError(null);
      setBootstrapAttempt((attempt) => attempt + 1);
      showToast('Your store is ready. A 7-day trial has started.');
    } catch (error) {
      showToast(error?.message || 'Your store could not be created. Please retry.', 'error');
    } finally {
      setSetupRunning(false);
    }
  }, [setupRunning, showToast, user]);

  const handleLogout = useCallback(async () => {
    clearStoreSelectionCache();
    try {
      await signOut(auth);
      setUserDoc(null);
      setStoreData(null); setMembership(null); setStoreSetupError(null);
      setBills([]); setInventory([]); setCustomers([]); setSuppliers([]); setSettings({});
      navigate('public', 'home');
      showToast('Logged out');
    } catch (error) {
      showToast(readableFirebaseError(error, 'Could not sign out. Please retry.'), 'error');
    }
  }, [navigate, showToast]);

  useEffect(() => {
    const canReadSuppliers = !!membership && (membership.role === 'owner' || membership.role === 'accountant' || permissionsFor(membership).canManageKhata || permissionsFor(membership).canAddOrImportStock);
    if (!user || view !== 'tenant' || !selectedStoreId || !membership || !canReadSuppliers || !accessAllowed) {
      setSuppliers([]);
      return undefined;
    }
    return onSnapshot(
      storeCollection(selectedStoreId, 'suppliers'),
      (snapshot) => setSuppliers(docsOf(snapshot)),
      (error) => console.warn('Listener suppliers failed', error?.code || error?.message),
    );
  }, [user?.uid, view, selectedStoreId, membershipRole, membershipPermissionsKey, accessAllowed]);

  const userData = useMemo(() => {
    const subscription = storeData?.subscription || userDoc?.subscription || {};
    const createdFallback = user?.metadata?.creationTime ? new Date(user.metadata.creationTime).getTime() : Date.now();
    return {
      ...(userDoc || {}),
      ...(storeData || {}),
      storeId: selectedStoreId,
      storeType: storeData?.businessType || storeData?.storeType || 'pharmacy',
      role: membership?.role || userDoc?.role || 'worker',
      entitlement: effectiveEntitlement,
      permissions: membership?.permissions || {},
      email: userDoc?.email || user?.email || '',
      plan: storeData?.plan || subscription?.plan || userDoc?.plan || '7 Days Free Trial',
      status: storeData?.status || subscription?.status || userDoc?.status || 'Active',
      subscriptionEndsAt: storeData?.subscriptionEndsAt || subscription?.endsAt || userDoc?.subscriptionEndsAt || null,
      referralCode: storeData?.referralCode || userDoc?.referralCode || null,
      referrals: Array.isArray(storeData?.referrals) ? storeData.referrals : [],
      createdAt: storeData?.createdAt || userDoc?.createdAt || createdFallback,
      settings: settings || {},
    };
  }, [userDoc, storeData, selectedStoreId, membership, settings, user, effectiveEntitlement]);

  const switchStore = async (storeId) => {
    if (!user || storeId === selectedStoreId) return;
    const selected = await getDoc(doc(db, 'stores', storeId));
    if (!selected.exists() || selected.get('ownerUid') !== user.uid || (storeId !== user.uid && selected.get('parentStoreId') !== user.uid)) {
      throw new Error('This shop could not be verified.');
    }
    await updateDoc(doc(db, 'users', user.uid), { activeStoreId: storeId, updatedAt: serverTimestamp() });
    setMembership(null);
    setStoreData(null);
    setPath('dashboard');
    setBootstrapAttempt((attempt) => attempt + 1);
  };

  const switchSiteView = () => setSiteView((current) => current === 'mobile' ? 'desktop' : 'mobile');
  const ViewIcon = siteView === 'mobile' ? Monitor : Smartphone;

  let content;
  if (firebaseConfigError) {
    content = (
      <main className="min-h-dvh grid place-items-center bg-ink-950 p-6">
        <section role="alert" className="max-w-xl rounded-2xl border border-red-400/30 bg-red-950/30 p-6 text-center">
          <h1 className="text-lg font-bold text-white">App configuration is incomplete</h1>
          <p className="mt-2 text-sm text-slate-300">{firebaseConfigError}</p>
          <p className="mt-3 text-xs text-slate-400">Set the Firebase web configuration in the Vercel project environment variables, then redeploy.</p>
        </section>
      </main>
    );
  } else if (authObserverError) {
    content = (
      <main className="min-h-dvh grid place-items-center bg-ink-950 p-6">
        <section role="alert" className="max-w-xl rounded-2xl border border-red-400/30 bg-red-950/30 p-6 text-center">
          <h1 className="text-lg font-bold text-white">Sign-in state unavailable</h1>
          <p className="mt-2 text-sm text-slate-300">{authObserverError}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15">Reload app</button>
        </section>
      </main>
    );
  } else if (/^\/store\/[^/]+\/?$/.test(window.location.pathname)) {
    const storeId = decodeURIComponent(window.location.pathname.split('/')[2] || '');
    content = <OnlineStore storeId={storeId} />;
  } else if (view === 'admin') {
    const isSuperAdmin = user?.email?.toLowerCase() === 'admin@mediveu.com';
    content = !authReady
      ? <FullScreenLoader />
      : isSuperAdmin
        ? <AdminPanel navigate={navigate} showToast={showToast} />
        : <AdminLogin navigate={navigate} />;
  } else if (!authReady || (user && view === 'tenant' && (!userDoc || !membership || !storeData || !primaryStore || entitlement === undefined) && !storeSetupError)) {
    content = <FullScreenLoader />;
  } else if (view === 'tenant' && user && accessBlocked === 'disabled') {
    content = <main className="min-h-dvh grid place-items-center bg-ink-950 p-6"><section role="alert" className="max-w-lg rounded-2xl border border-amber-400/30 bg-amber-950/20 p-8 text-center"><h1 className="text-xl font-bold text-white">Access disabled by store owner</h1><p className="mt-2 text-sm text-slate-300">Your store access has been turned off. Contact the store owner for help.</p><button type="button" onClick={handleLogout} className="mt-5 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15">Sign out</button></section></main>;
  } else if (view === 'tenant' && user && membership && !accessAllowed) {
    content = <main className="min-h-dvh bg-ink-950 px-4 py-8 text-white sm:px-6"><section className="mx-auto max-w-6xl"><div className="rounded-2xl border border-white/10 bg-ink-900 p-6 sm:p-8" role="status"><h1 className="text-2xl font-bold">Plan Verification / Upgrade Required</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Your store plan is expired or could not be verified. Your existing store data remains safe. {membership.role === 'owner' ? 'Upgrade below or contact support if you have already paid.' : 'Please contact your store owner to restore access.'}</p><button type="button" onClick={handleLogout} className="mt-5 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15">Sign out</button></div>{membership.role === 'owner' && <SubscriptionPlans user={user} userData={userData} showToast={showToast} />}</section></main>;
  } else if (view === 'tenant' && user && storeSetupError) {
    content = (
      <StoreSetupError
        error={storeSetupError}
        running={setupRunning}
        onRetry={() => { if (!setupRunning) setBootstrapAttempt((attempt) => attempt + 1); }}
        onCreateStore={handleCreateOwnStore}
        onSignOut={handleLogout}
      />
    );
  } else if (view === 'tenant' && user) {
    content = (
      <TenantApp
        key={userData.storeId}
        onSwitchStore={switchStore}
        primaryOwner={userDoc?.storeId === user.uid && membership?.role === 'owner'}
        user={{ ...user, storeId: selectedStoreId, role: userData.role, permissions: userData.permissions }}
        activeStoreId={selectedStoreId}
        userData={userData}
        path={path}
        setPath={setPath}
        navigate={navigate}
        showToast={showToast}
        onLogout={handleLogout}
        data={{ inventory, bills, customers, suppliers, expenses, cashbook, returns, quotations, supplierTransactions, customerTransactions }}
        showViewToggle={Capacitor.isNativePlatform() && showViewToggle}
        siteView={siteView}
        onSwitchSiteView={switchSiteView}
        onHideViewToggle={() => { persistentStore.setItem('mediveu-view-toggle', 'hidden'); setShowViewToggle(false); }}
        onShowViewToggle={() => { persistentStore.removeItem('mediveu-view-toggle'); sessionStore.removeItem('mediveu-view-toggle'); setShowViewToggle(true); }}
      />
    );
  } else {
    content = <PublicSite navigate={navigate} showToast={showToast} tab={path} setTab={setPath} />;
  }

  return (
    <>
      <Suspense fallback={<FullScreenLoader />}>{content}</Suspense>
      {showLoginSplash && view === 'tenant' && user && <PremiumLoginSplash onComplete={finishLoginSplash} onSkip={finishLoginSplash} />}
      {Capacitor.isNativePlatform() && showViewToggle && view !== 'tenant' && (
        <div className={`view-mode-toggle no-print ${view === 'public' ? 'view-mode-toggle-public' : ''}`}>
          <button className="view-mode-toggle-action" type="button" onClick={switchSiteView}
            aria-label={`Switch to ${siteView === 'mobile' ? 'Desktop Site View' : 'Mobile View'}`}>
            <ViewIcon size={16} aria-hidden="true" />
            <span>{siteView === 'mobile' ? 'Desktop Site View' : 'Mobile View'}</span>
          </button>
          <button className="view-mode-toggle-dismiss" type="button" onClick={() => { persistentStore.setItem('mediveu-view-toggle', 'hidden'); setShowViewToggle(false); }} aria-label="Hide view toggle" title="Hide view toggle">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
      {toast && <Toast key={toast.key} message={toast.message} type={toast.type} onClose={closeToast} />}
      {Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' && <><ApkUpdateModal /><AndroidUpdateModal /></>}
    </>
  );
}

export default function App() {
  useEffect(() => initializeOtaUpdates(), []);
  useEffect(() => initializeAndroidUpdates(), []);
  if (window.location.pathname.replace(/\/$/, '') === '/promote-assets') {
    return <Suspense fallback={<FullScreenLoader />}><PromotionHub /></Suspense>;
  }
  return <AuthenticatedApp />;
}
