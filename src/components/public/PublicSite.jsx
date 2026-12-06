import React, { useEffect, useState } from 'react';
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { Receipt, Package, Smartphone, BarChart3, ShieldCheck, Users, Check, ArrowRight, Menu, X, Phone, Mail, Download, LockKeyhole, Sparkles } from 'lucide-react';
import { auth } from '../../firebase';
import { persistentStore, sessionStore } from '../../lib/sessionStore';
import { markFreshLogin } from '../../lib/loginSplash';
import { BrandMark, Button, Card, Field, cn } from '../ui';
import LegalDocuments from '../LegalDocuments';

const FEATURE_SECTIONS = [
  { icon: Receipt, title: 'GST billing & fast POS', features: ['GST invoices with CGST, SGST and IGST; UPI QR and shop signature on bills', '58mm/80mm thermal receipts, direct Bluetooth printing and A4 invoices', 'Camera and USB barcode scanning; hold and park bills; F2/F8 desktop shortcuts', 'Offline-first billing queue with automatic sync after reconnection'] },
  { icon: Package, title: 'Medical & pharmacy pro', features: ['Multi-batch stock and expiry tracking with FEFO workflows', 'Loose tablet and strip-to-tablet billing', 'Salt/composition substitute finder', 'Schedule H/H1 drug register with doctor and patient capture', 'IndexedDB-backed medicine master catalogue with 2.5–3.5 lakh medicine records'] },
  { icon: BarChart3, title: 'CA-ready accounting', features: ['Profit & Loss and Balance Sheet reports', 'Party-wise ledgers with PDF export and WhatsApp sharing', 'GSTR-1, HSN summary and GSTR-3B summary', 'Cashbook, expenses, quotations and credit/debit returns'] },
  { icon: Users, title: 'Growth & operations suite', features: ['Multi-shop switcher and staff roles with permissions (RBAC)', 'Customer khata and WhatsApp payment reminders', 'One-tap daily closing report sharing on WhatsApp', 'Online storefront and delivery tracking', 'Staff attendance and payroll', 'One-click bulk Excel/CSV import'] },
];

const BUSINESS_TYPES = [
  { name: 'Medical & Pharmacy', detail: 'Batch, expiry, FEFO, medicine substitutions and regulated drug-register workflows.' },
  { name: 'Kirana & Grocery', detail: 'Quick barcode checkout, GST invoices, stock control and customer khata for daily retail.' },
  { name: 'Electronics & Mobile', detail: 'Track device IMEI/serial details, warranty information, purchases and sales.' },
  { name: 'Garments & Footwear', detail: 'Organize products by size and color variants, with stock and billing in one place.' },
  { name: 'Hardware, Cosmetics & Wholesale', detail: 'Flexible product catalogues, party ledgers, quotations and bulk purchase workflows.' },
];

const FAQS = [
  { question: 'Can I create GST bills with Mediveu ERP?', answer: 'Yes. Mediveu ERP creates GST invoices with CGST, SGST and IGST, supports UPI QR and shop signatures, and prints on thermal or A4 printers.' },
  { question: 'Does the pharmacy software support Schedule H and H1 drug registers?', answer: 'Yes. Pharmacy workflows include a Schedule H/H1 drug register with doctor and patient capture, plus batch, expiry and FEFO stock tracking.' },
  { question: 'Can I connect a Bluetooth thermal printer?', answer: 'Mediveu ERP supports 58mm and 80mm thermal receipts and direct Bluetooth printing on compatible Android devices, as well as A4 invoices.' },
  { question: 'Does billing work without an internet connection?', answer: 'Billing can continue offline with an offline-first queue. Pending bills sync when the connection returns; cloud features need an internet connection.' },
  { question: 'Can I manage multiple stores and staff access?', answer: 'Yes. Multi-shop switching and role-based staff permissions help teams work in the correct store with appropriate access.' },
  { question: 'Is an Android APK available?', answer: 'Yes. An Android app is available alongside the web app, with updates and cloud sync for supported store workflows.' },
];

const PLANS = [
  { name: 'Free Trial', price: '0', period: '7 days', text: 'All features, no card required.', cta: 'Start Free Trial' },
  { name: 'Monthly', price: '249', period: 'month', text: 'Secure checkout available after sign-in.', cta: 'Sign in to upgrade', featured: true },
  { name: 'Yearly', price: '2,799', period: 'year', text: 'Secure checkout available after sign-in.', cta: 'Sign in to upgrade' },
];

const TABS = ['home', 'features', 'pricing', 'contact'];
const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

function authError(err) {
  const map = {
    'auth/invalid-credential': 'Invalid email or password.',
    'auth/user-not-found': 'No account found with this email.',
    'auth/wrong-password': 'Invalid email or password.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/email-already-in-use': 'This email is already registered. Please log in.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes, then try again.',
    'auth/user-disabled': 'This account is disabled. Contact MEDIVEU support.',
    'auth/operation-not-allowed': 'Email and password sign-in is not enabled for this Firebase project. Contact MEDIVEU support.',
    'auth/network-request-failed': 'No internet connection. Reconnect and try again.',
  };
  return map[err?.code] || String(err?.message || 'Something went wrong').replace('Firebase:', '').trim();
}

function Home({ setTab }) {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(30,123,240,0.25),transparent_60%)]" aria-hidden="true" />
        <div className="relative max-w-6xl mx-auto px-4 pt-16 pb-20 md:pt-24 md:pb-28 text-center">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-brand-green border border-brand-green/30 bg-brand-green/10 rounded-full px-3 py-1">
            <ShieldCheck size={14} /> Complete Pharmacy &amp; Retail ERP
          </span>
          <h1 className="mt-6 text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-white text-balance leading-[1.05]">
            Smart billing & stock for <span className="gradient-text">every store</span>
          </h1>
          <p className="mt-5 text-base md:text-lg text-slate-400 max-w-2xl mx-auto text-pretty">
            MEDIVEU ERP helps pharmacies, wholesalers and retail stores create GST invoices in seconds, manage products and stock on mobile, laptop or desktop, even offline.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
            <Button onClick={() => setTab('register')} className="px-6 py-3">Start 7-day free trial <ArrowRight size={16} /></Button>
            <Button variant="secondary" onClick={() => setTab('login')} className="px-6 py-3">Login to store</Button>
          </div>
          <div className="mt-10 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-400">
            {['GST ready', 'Works offline', 'Thermal & A4 print', 'WhatsApp share'].map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5"><Check size={14} className="text-brand-green" /> {t}</span>
            ))}
          </div>
        </div>
      </section>
      <FeaturesGrid />
      <Comparison />
      <Faq />
      <Pricing setTab={setTab} />
    </>
  );
}

function InstallAppCard() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => Capacitor.isNativePlatform() || window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    const onPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) {
      setShowInstructions((visible) => !visible);
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
      setInstallPrompt(null);
    } catch {
      setInstallPrompt(null);
      setShowInstructions(true);
    }
  };

  if (isNativeAndroid()) return null;

  return (
    <Card className="mt-6 p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center gap-4 justify-between">
      <div className="flex items-start gap-3 min-w-0">
        <span className="w-10 h-10 shrink-0 rounded-xl bg-brand-sky/10 text-brand-sky grid place-items-center"><Smartphone size={20} /></span>
        <div className="min-w-0">
          <h3 className="font-semibold text-white">{installed ? 'MEDIVEU ERP is installed' : 'Use MEDIVEU like an app'}</h3>
          <p className="text-sm text-slate-400 mt-1">{installed ? 'You are using MEDIVEU as an installed app.' : 'Install it on your phone or computer for a full-screen shortcut and offline access, or download the Android release.'}</p>
          {showInstructions && !installed && (
            <p className="text-sm text-slate-300 mt-2" role="status">{/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'Open Share and tap Add to Home Screen.' : 'Open your browser menu and choose Install app or Add to Home screen.'}</p>
          )}
        </div>
      </div>
      <div className="flex flex-col sm:flex-row w-full md:w-auto gap-2 shrink-0">
        {!installed && <Button variant="secondary" className="w-full md:w-auto" onClick={install}><Download size={16} /> {showInstructions && !installPrompt ? 'Hide install steps' : 'Install web app'}</Button>}
        {!installed && <a href="https://www.mediveu.site/mediveu.apk" download="mediveu.apk" className="btn-ghost justify-center" aria-label="Download the MEDIVEU Android APK">
          <Download size={16} /> Android APK
        </a>}
      </div>
    </Card>
  );
}

function FeaturesGrid() {
  const [business, setBusiness] = useState(BUSINESS_TYPES[0].name);
  const selectedBusiness = BUSINESS_TYPES.find((item) => item.name === business) || BUSINESS_TYPES[0];
  return (
    <section id="features" className="max-w-6xl mx-auto px-4 py-16 scroll-mt-24">
      <h2 className="text-3xl md:text-4xl font-extrabold text-white text-center text-balance">Explore all Mediveu ERP features</h2>
      <p className="text-slate-400 text-center mt-3 max-w-2xl mx-auto">A single workspace for billing, stock, accounting and everyday operations across Indian retail businesses.</p>
      <div className="mt-8" aria-label="Choose your business type">
        <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Business types">
          {BUSINESS_TYPES.map((item) => <button key={item.name} type="button" role="tab" aria-selected={business === item.name} onClick={() => setBusiness(item.name)} className={cn('min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition', business === item.name ? 'border-brand-sky bg-brand-sky/15 text-white' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]')}>{item.name}</button>)}
        </div>
        <p className="mt-2 min-h-6 text-sm text-slate-400" role="tabpanel">{selectedBusiness.detail}</p>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {FEATURE_SECTIONS.map(({ icon: Icon, title, features }) => (
          <Card key={title} className="p-5 sm:p-6">
            <div className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-gradient text-white"><Icon size={20} /></span><h3 className="font-bold text-white">{title}</h3></div>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-300">{features.map((feature) => <li key={feature} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-brand-green" /><span>{feature}</span></li>)}</ul>
          </Card>
        ))}
      </div>
      <InstallAppCard />
    </section>
  );
}

function Comparison() {
  const rows = [
    ['Mobile APK + web cloud sync', 'Often desktop-first'],
    ['Offline billing queue with later sync', 'Varies by product'],
    ['Works with supported printers and scanners', 'May require specific hardware'],
    ['Pharmacy, grocery, electronics, garments and wholesale workflows', 'Often focused on one trade'],
  ];
  return <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="comparison-title">
    <h2 id="comparison-title" className="text-center text-3xl font-extrabold text-white text-balance">A practical alternative to traditional desktop billing tools</h2>
    <p className="mx-auto mt-3 max-w-2xl text-center text-slate-400">Compare capabilities and confirm fit for your shop before starting.</p>
    <div className="mt-8 overflow-x-auto rounded-2xl border border-white/10"><table className="w-full min-w-[540px] border-collapse text-left text-sm"><thead className="bg-white/[0.04] text-slate-200"><tr><th scope="col" className="p-4">Capability</th><th scope="col" className="p-4">Mediveu ERP</th><th scope="col" className="p-4">Traditional desktop tools</th></tr></thead><tbody>{rows.map(([ours, other]) => <tr key={ours} className="border-t border-white/10"><th scope="row" className="p-4 font-medium text-slate-300">{ours}</th><td className="p-4 text-brand-green">Included</td><td className="p-4 text-slate-400">{other}</td></tr>)}</tbody></table></div>
  </section>;
}

function Faq() {
  return <section id="faq" className="mx-auto max-w-4xl px-4 py-12 scroll-mt-24" aria-labelledby="faq-title">
    <h2 id="faq-title" className="text-center text-3xl font-extrabold text-white">Frequently asked questions</h2>
    <div className="mt-7 divide-y divide-white/10 rounded-2xl border border-white/10 px-5">{FAQS.map(({ question, answer }) => <details key={question} className="group py-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-white marker:text-brand-sky">{question}</summary><p className="pb-2 text-sm leading-relaxed text-slate-300">{answer}</p></details>)}</div>
  </section>;
}

function Pricing({ setTab }) {
  return (
    <section id="pricing" className="max-w-6xl mx-auto px-4 py-16 scroll-mt-24">
      <h2 className="text-3xl md:text-4xl font-extrabold text-white text-center">Simple, transparent pricing</h2>
      <div className="grid md:grid-cols-3 gap-4 mt-10">
        {PLANS.map((p) => (
          <Card key={p.name} className={cn('p-6 flex flex-col', p.featured && 'border-brand-sky/50 shadow-glow')}>
            {p.featured && <span className="self-start text-[11px] font-bold uppercase tracking-wider text-white bg-brand-gradient rounded-full px-2.5 py-0.5 mb-3">Most popular</span>}
            <h3 className="font-bold text-white text-lg">{p.name}</h3>
            <div className="mt-3 text-4xl font-extrabold text-white">₹{p.price}<span className="text-sm font-medium text-slate-400"> / {p.period}</span></div>
            <p className="text-sm text-slate-400 mt-2 flex-1">{p.text}</p>
            <Button variant={p.featured ? 'primary' : 'secondary'} className="mt-6 w-full" onClick={() => setTab(p.name === 'Free Trial' ? 'register' : 'login')}>{p.cta}</Button>
          </Card>
        ))}
      </div>
      <p className="mt-5 text-center text-xs text-slate-500">Payments are verified securely before a subscription is activated. Sign in to manage or upgrade your store plan.</p>
    </section>
  );
}

function Contact() {
  return (
    <section id="contact" className="max-w-3xl mx-auto px-4 py-20 text-center scroll-mt-24">
      <h2 className="text-3xl font-extrabold text-white">Contact MEDIVEU ERP</h2>
      <p className="text-slate-400 mt-3">Need help with setup, plans or migration? We are here.</p>
      <div className="grid sm:grid-cols-2 gap-4 mt-8">
        <Card className="p-6"><Mail className="mx-auto text-brand-sky" /><a href="mailto:salauddeen680@gmail.com" className="mt-2 inline-block text-white font-semibold hover:text-brand-sky focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">salauddeen680@gmail.com</a></Card>
        <Card className="p-6"><Phone className="mx-auto text-brand-green" /><div className="mt-2 text-white font-semibold">Mon - Sat, 10am - 7pm</div></Card>
      </div>
    </section>
  );
}

function AuthCard({ title, subtitle, children, setTab }) {
  return (
    <section className="auth-scene">
      <div className="auth-layout">
        <div className="auth-story">
          <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
          <div className="auth-orbit auth-orbit-two" aria-hidden="true" />
          <div className="auth-story-content">
            <span className="auth-eyebrow"><Sparkles size={14} /> MEDIVEU SECURE ACCESS</span>
            <h2>Care for your<br /><span>business, clearly.</span></h2>
            <p>One calm place for billing, stock, customers and the daily work that keeps your pharmacy moving.</p>
            <div className="auth-trust"><LockKeyhole size={15} /> Your account is protected by Firebase Authentication</div>
          </div>
        </div>
        <Card className="auth-panel">
          <div className="auth-brand"><BrandMark /></div>
          <h1>{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
          {children}
          <div className="auth-footer"><ShieldCheck size={14} /> Secure access to your store workspace</div>
          <nav aria-label="Legal information" className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs">
            <button type="button" onClick={() => setTab?.('privacy')} className="text-slate-400 underline-offset-4 hover:text-brand-sky hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">Privacy Policy</button>
            <button type="button" onClick={() => setTab?.('terms')} className="text-slate-400 underline-offset-4 hover:text-brand-sky hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">Terms &amp; Conditions</button>
          </nav>
        </Card>
      </div>
    </section>
  );
}

function Login({ setTab, showToast }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    markFreshLogin(sessionStore);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      showToast('Logged in successfully');
    } catch (err) {
      sessionStore.removeItem('mediveu-fresh-login-pending');
      showToast(authError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Login to your store" subtitle="Welcome back to MEDIVEU ERP" setTab={setTab}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        <div className="flex justify-end">
          <button type="button" onClick={() => { setTab('forgot'); }} className="text-sm text-brand-sky hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">Forgot password?</button>
        </div>
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Logging in...' : 'Login securely'} <ArrowRight size={16} /></Button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400">New here? <button onClick={() => setTab('register')} className="text-brand-sky font-semibold hover:underline">Create account</button></p>
    </AuthCard>
  );
}

function ForgotPassword({ setTab, showToast }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      showToast('Password reset link sent. Check your inbox.');
      setTab('login');
    } catch (error) {
      showToast(authError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Reset your password" subtitle="We will email a secure link to get you back into your store." setTab={setTab}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Account email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" />
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending secure link...' : 'Send reset link'} <ArrowRight size={16} /></Button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400"><button onClick={() => setTab('login')} className="text-brand-sky font-semibold hover:underline">Back to login</button></p>
    </AuthCard>
  );
}

function Register({ setTab, showToast }) {
  const [form, setForm] = useState(() => ({
    storeName: '', storeType: 'pharmacy', phone: '', email: '', password: '', invitationCode: '',
    ownerReferralCode: new URLSearchParams(window.location.search).get('ref') || persistentStore.getItem('pendingReferralCode') || '',
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const invitationCode = form.invitationCode.trim();
    const ownerReferralCode = invitationCode ? '' : form.ownerReferralCode.trim();
    const registration = {
      storeName: form.storeName.trim(),
      storeType: form.storeType,
      phone: form.phone.trim(),
      invitationCode,
      referralCode: ownerReferralCode,
    };
    sessionStore.setItem('mediveu-registration', JSON.stringify(registration));
    if (ownerReferralCode) {
      persistentStore.setItem('pendingReferralCode', ownerReferralCode.toUpperCase());
      sessionStore.setItem('mediveu-owner-referral-code', JSON.stringify({ email: form.email.trim().toLowerCase(), code: ownerReferralCode }));
    } else {
      sessionStore.removeItem('mediveu-owner-referral-code');
    }
    try {
      await createUserWithEmailAndPassword(auth, form.email.trim(), form.password);
      showToast('Account created. Your store is being set up now.');
    } catch (err) {
      sessionStore.removeItem('mediveu-registration');
      sessionStore.removeItem('mediveu-owner-referral-code');
      showToast(authError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Create your store account" subtitle="7 days free. No card required." setTab={setTab}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Staff / team invitation code (optional)" id="team-invitation-code" value={form.invitationCode} onChange={set('invitationCode')} autoComplete="off" placeholder="For joining an existing store as a teammate" />
        {!form.invitationCode.trim() && <>
          <Field label="Owner referral code (optional)" id="owner-referral-code" value={form.ownerReferralCode} onChange={set('ownerReferralCode')} autoComplete="off" placeholder="MEDI-…" />
          <p className="-mt-2 text-xs text-slate-500">For tracking owner referrals and rewards only. It never signs you in or grants store access.</p>
        </>}
        {!form.invitationCode.trim() && <Field as="select" label="Business type" value={form.storeType} onChange={set('storeType')}><option value="pharmacy">Pharmacy / Medical store</option><option value="retail">General retail store</option></Field>}
        <Field label="Store Name" value={form.storeName} onChange={set('storeName')} required={!form.invitationCode.trim()} placeholder={form.invitationCode.trim() ? 'Not needed when joining a store' : ''} />
        <Field label="Mobile" type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} />
        <Field label="Email" type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
        <Field label="Password" type="password" minLength={6} value={form.password} onChange={set('password')} required autoComplete="new-password" />
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Creating...' : 'Register & start trial'}</Button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400">Already have an account? <button onClick={() => setTab('login')} className="text-brand-sky font-semibold hover:underline">Login</button></p>
    </AuthCard>
  );
}

export default function PublicSite({ showToast, tab, setTab }) {
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('ref') && tab !== 'register') setTab('register');
  }, [tab, setTab]);
  const current = ['home', 'features', 'pricing', 'contact', 'login', 'register', 'forgot', 'privacy', 'terms'].includes(tab) ? tab : 'home';
  const goTab = (t) => { setTab(t); setMenu(false); window.scrollTo(0, 0); };

  const page = {
    home: <Home setTab={goTab} />,
    features: <FeaturesGrid />,
    pricing: <Pricing setTab={goTab} />,
    contact: <Contact />,
    login: <Login setTab={goTab} showToast={showToast} />,
    register: <Register setTab={goTab} showToast={showToast} />,
    forgot: <ForgotPassword setTab={goTab} showToast={showToast} />,
    privacy: <LegalDocuments type="privacy" onBack={goTab} />,
    terms: <LegalDocuments type="terms" onBack={goTab} />,
  }[current];

  return (
    <div className="min-h-dvh flex flex-col bg-ink-950">
      <header className="site-header sticky top-0 z-40 border-b border-white/[0.07] bg-ink-950/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <button onClick={() => goTab('home')} aria-label="MEDIVEU ERP home"><BrandMark size="sm" /></button>
          <nav className="hidden md:flex items-center gap-1" aria-label="Website">
            {TABS.map((t) => (
              <button key={t} onClick={() => goTab(t)} aria-current={current === t ? 'page' : undefined}
                className={cn('px-3 py-2 rounded-lg text-sm font-medium capitalize', current === t ? 'text-white bg-white/[0.06]' : 'text-slate-400 hover:text-white')}>{t}</button>
            ))}
          </nav>
          <div className="hidden md:flex items-center gap-2">
            <Button variant="ghost" onClick={() => goTab('login')}>Sign in</Button>
            <Button onClick={() => goTab('register')}>Start free</Button>
          </div>
          <div className="flex items-center gap-1 md:hidden">
            <button type="button" onClick={() => goTab('login')} className="min-h-10 rounded-lg px-2 text-xs font-semibold text-slate-200">Sign in</button>
            <button type="button" onClick={() => goTab('register')} className="min-h-10 whitespace-nowrap rounded-lg bg-brand-gradient px-2.5 text-xs font-bold text-white">Start free</button>
            <button className="grid min-h-10 min-w-10 place-items-center rounded-lg text-slate-300" onClick={() => setMenu((m) => !m)} aria-label="Toggle menu" aria-expanded={menu}>{menu ? <X /> : <Menu />}</button>
          </div>
        </div>
        {menu && (
          <div className="md:hidden border-t border-white/[0.07] px-4 py-3 space-y-1 bg-ink-900">
            {TABS.map((t) => <button key={t} onClick={() => goTab(t)} className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 capitalize hover:bg-white/5">{t}</button>)}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button variant="secondary" onClick={() => goTab('login')}>Login</Button>
              <Button onClick={() => goTab('register')}>Free Trial</Button>
            </div>
          </div>
        )}
      </header>
      <main className="flex-1">
        <div key={current} className={['login', 'register', 'forgot'].includes(current) ? 'auth-screen-enter' : undefined}>
          {page}
        </div>
      </main>
      <footer className="border-t border-white/[0.07] px-0 pt-8 pb-[max(2rem,env(safe-area-inset-bottom,0px))]">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-500">
          <BrandMark size="sm" />
          <span>&copy; {new Date().getFullYear()} MEDIVEU ERP. All rights reserved.</span>
          <nav aria-label="Legal information" className="flex gap-4">
            <button type="button" onClick={() => goTab('privacy')} className="hover:text-brand-sky focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">Privacy Policy</button>
            <button type="button" onClick={() => goTab('terms')} className="hover:text-brand-sky focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky rounded">Terms &amp; Conditions</button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
