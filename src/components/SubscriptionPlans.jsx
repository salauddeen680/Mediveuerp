import React, { useState } from 'react';
import useSWR from 'swr';
import { ArrowRight, Check, Crown, ShieldCheck, Sparkles } from 'lucide-react';
import { auth } from '../firebase';
import { apiUrl, parseApiResponse } from '../lib/api';
import { persistentStore, sessionStore } from '../lib/sessionStore';
import { Button, Card, Field, PageHeader } from './ui';

const PLAN_CARDS = [
  { id: 'trial', name: 'Starter', price: 0, display: '₹0', period: '7 days', text: 'Explore the full MEDIVEU workflow before upgrading.', features: ['All core ERP features', 'Offline-ready billing', 'No card required'], featured: false },
  { id: 'monthly', name: 'Monthly', price: 249, display: '₹249', period: 'month', text: 'Flexible access for growing medical stores.', features: ['Unlimited billing', 'All bill templates'], featured: true },
  { id: 'yearly', name: 'Yearly', price: 2799, display: '₹2,799', period: 'year', text: 'Best value for stores using MEDIVEU all year.', features: ['Everything in Monthly', 'One annual payment', 'Priority support'], featured: false },
];

let razorpayScriptPromise;

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) resolve();
      else reject(new Error('Secure checkout did not initialize. Please retry.'));
    };
    script.onerror = () => reject(new Error('Secure checkout could not be loaded. Check your connection and retry.'));
    document.head.appendChild(script);
  }).catch((error) => {
    razorpayScriptPromise = undefined;
    throw error;
  });

  return razorpayScriptPromise;
}

export default function SubscriptionPlans({ user, userData, showToast, navigate }) {
  const [referralCode, setReferralCode] = useState(() => {
    const queryCode = new URLSearchParams(window.location.search).get('ref') || '';
    const pendingCode = persistentStore.getItem('pendingReferralCode') || '';
    try {
      const saved = JSON.parse(sessionStore.getItem('mediveu-owner-referral-code') || 'null');
      return queryCode || pendingCode || (saved?.email === String(user?.email || '').trim().toLowerCase() ? saved.code || '' : '');
    } catch {
      return queryCode;
    }
  });
  const [checkoutPlan, setCheckoutPlan] = useState('');
  const [applyingReferral, setApplyingReferral] = useState(false);
  const isOwner = userData?.role === 'owner';
  const { data: referralState, error: referralError, mutate: refreshReferral } = useSWR(isOwner && user?.uid ? ['referral-dashboard', user.uid] : null, async () => {
    const token = await auth.currentUser.getIdToken();
    const response = await fetch(apiUrl('/api/referral-dashboard'), { headers: { Authorization: `Bearer ${token}` } });
    const result = await parseApiResponse(response, 'Referral service returned an invalid response.');
    if (!response.ok) throw new Error(result.error || 'Could not check referral eligibility.');
    return result;
  });
  const appliedCode = referralState?.appliedCode || userData?.referredByCode || '';

  const applyReferral = async () => {
    const code = referralCode.trim();
    if (!code || appliedCode) return;
    setApplyingReferral(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch(apiUrl('/api/referral-dashboard'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'attribute', referralCode: code }),
      });
      const result = await parseApiResponse(response, 'Referral service returned an invalid response.');
      if (!response.ok) throw new Error(result.error || 'Could not apply referral code.');
      persistentStore.removeItem('pendingReferralCode');
      sessionStore.removeItem('mediveu-owner-referral-code');
      await refreshReferral({ ...referralState, appliedCode: result.referralCode, canApplyReferral: false }, { revalidate: false });
      showToast('Referral code applied.');
    } finally {
      setApplyingReferral(false);
    }
  };

  const startTrial = () => {
    if (!user) {
      showToast('Please sign in before opening your store.', 'error');
      navigate?.('public', 'login');
      return;
    }
    showToast('Your 7-day trial began when you created your account.');
    navigate?.('app', 'pos');
  };

  const startCheckout = async (planId) => {
    if (!user) {
      showToast('Please sign in before upgrading.', 'error');
      navigate?.('public', 'login');
      return;
    }
    const authUser = auth.currentUser;
    if (!authUser) {
      showToast('Your login session has expired. Please log in again before upgrading.', 'error');
      navigate?.('public', 'login');
      return;
    }
    setCheckoutPlan(planId);
    try {
      if (referralCode.trim() && !appliedCode && referralState?.canApplyReferral) await applyReferral();
      const token = await authUser.getIdToken();
      const response = await fetch(apiUrl('/api/create-order'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planId }),
      });
      const order = await parseApiResponse(response, 'Payment service returned an invalid response. Check your connection and retry.');
      if (!response.ok) throw new Error(order.error || 'Could not start checkout.');
      await loadRazorpay();
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'MEDIVEU ERP',
        description: planId === 'monthly' ? 'Monthly subscription' : 'Yearly subscription',
        order_id: order.id,
        prefill: { email: user.email || '' },
        theme: { color: '#38bdf8' },
        handler: async (payment) => {
          try {
            const authUser = auth.currentUser;
            if (!authUser) throw new Error('Your login session has expired. Please log in again. Do not pay again; contact support if you were charged.');
            const verifyToken = await authUser.getIdToken();
            const verifyResponse = await fetch(apiUrl('/api/verify-payment'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verifyToken}` },
              body: JSON.stringify(payment),
            });
            const result = await parseApiResponse(verifyResponse, 'Payment verification service returned an invalid response. Please contact support before trying to pay again.');
            if (!verifyResponse.ok || !result.verified) throw new Error(result.error || 'This payment needs review. Do not pay again; contact support.');
            showToast(result.referralRewardDays ? `Payment verified. Your referrer earned ${result.referralRewardDays} reward days.` : 'Payment verified. Your subscription is active.');
            sessionStore.removeItem('mediveu-owner-referral-code');
            setReferralCode('');
          } catch (error) {
            showToast(error.message || 'Payment was received but could not be verified. Do not pay again; contact support.', 'error');
          } finally {
            setCheckoutPlan('');
          }
        },
        modal: { ondismiss: () => setCheckoutPlan('') },
      });
      checkout.on('payment.failed', (event) => {
        showToast(event.error?.description || 'Payment was not completed.', 'error');
        setCheckoutPlan('');
      });
      checkout.open();
    } catch (error) {
      showToast(error.message || 'Could not start secure checkout.', 'error');
      setCheckoutPlan('');
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-4 sm:py-8">
      <PageHeader title="Choose the right plan" subtitle="Secure, verified subscriptions for your store." icon={<Crown size={20} />} />
      {isOwner && appliedCode ? <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-brand-green/10 px-4 py-2 text-sm font-semibold text-brand-green"><Check size={16} /> Referral applied: {appliedCode}</div> : isOwner && referralState?.canApplyReferral ? <div className="mb-5 flex max-w-xl items-end gap-3"><div className="flex-1"><Field label="Referral code (optional)" id="subscription-referral-code" value={referralCode} onChange={(event) => setReferralCode(event.target.value)} placeholder="Referral code" autoComplete="off" /></div><Button variant="secondary" disabled={!referralCode.trim() || applyingReferral} onClick={() => void applyReferral().catch((error) => showToast(error.message, 'error'))}>{applyingReferral ? 'Applying…' : 'Apply'}</Button></div> : isOwner && referralError ? <p role="alert" className="mb-5 text-sm text-red-200">Referral eligibility could not be loaded.</p> : null}
      <div className="grid md:grid-cols-3 gap-4 lg:gap-6 items-stretch">
        {PLAN_CARDS.map((plan) => (
          <Card key={plan.id} className={`relative p-5 sm:p-6 flex flex-col ${plan.featured ? 'border-brand-sky/40 shadow-glow bg-gradient-to-b from-sky-500/[0.08] to-ink-900' : ''}`}>
            {plan.featured && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-brand-sky px-3 py-1 text-[10px] tracking-wide text-ink-950 font-extrabold uppercase">Most popular</span>}
            <div className="flex items-center justify-between gap-2 mt-1"><h2 className="text-lg font-bold text-white">{plan.name}</h2>{plan.featured && <Sparkles size={17} className="text-brand-sky" />}</div>
            <p className="text-sm text-slate-400 mt-2 min-h-10">{plan.text}</p>
            <p className="mt-5 text-4xl font-extrabold tracking-tight text-white">{plan.display}<span className="text-sm font-medium text-slate-400"> / {plan.period}</span></p>
            <ul className="mt-6 space-y-3 flex-1">
              {plan.features.map((feature) => <li key={feature} className="flex items-start gap-2 text-sm text-slate-300"><Check size={16} className="text-brand-green mt-0.5 shrink-0" /> {feature}</li>)}
            </ul>
            <Button variant={plan.featured ? 'primary' : 'secondary'} className="w-full mt-7" onClick={plan.id === 'trial' ? startTrial : () => startCheckout(plan.id)} disabled={Boolean(checkoutPlan) || applyingReferral || (plan.id === 'trial' && userData?.entitlement?.source !== 'trial')}>
              {plan.id === 'trial' ? 'Trial available at signup' : checkoutPlan === plan.id ? 'Opening secure checkout…' : `Upgrade to ${plan.name}`} <ArrowRight size={16} />
            </Button>
          </Card>
        ))}
      </div>
      <div role="note" className="mt-5 rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 flex items-start gap-3 text-xs text-slate-400"><ShieldCheck size={17} className="text-brand-green shrink-0" /><p>Payments are verified server-side before any plan change. Referral rewards are recorded only after a qualifying payment is verified.</p></div>
      {userData?.entitlement?.expiresAt && <p className="mt-3 text-center text-xs text-slate-500">Verified plan: {userData.entitlement.plan}. Expiry is {new Date(userData.entitlement.expiresAt?.toMillis?.() || userData.entitlement.expiresAt).toLocaleDateString('en-IN')}.</p>}
    </div>
  );
}
