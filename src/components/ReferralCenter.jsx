import React, { useState } from 'react';
import useSWR from 'swr';
import { getAndroidUpdateState } from '../lib/androidUpdates';
import { Check, Copy, Gift, Share2, ShieldCheck } from 'lucide-react';
import { auth } from '../firebase';
import { apiUrl, parseApiResponse } from '../lib/api';
import { Button, Card, Modal, PageHeader } from './ui';

async function fetchReferralDashboard() {
  const authUser = auth.currentUser;
  if (!authUser) throw new Error('Your login session has expired. Please log in again to view referral rewards.');
  const token = await authUser.getIdToken();
  const response = await fetch(apiUrl('/api/referral-dashboard'), { headers: { Authorization: `Bearer ${token}` } });
  const data = await parseApiResponse(response, 'Referral service returned an invalid response. Check your connection and retry.');
  if (!response.ok) throw new Error(data.error || 'Could not load referral rewards.');
  return data;
}

export default function ReferralCenter({ user, userData, showToast }) {
  const { data, error, isLoading, mutate } = useSWR(user?.uid ? ['referral-dashboard', user.uid] : null, fetchReferralDashboard, { refreshInterval: 10000, revalidateOnFocus: true });
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCode, setShareCode] = useState('');
  const [shareError, setShareError] = useState('');
  const [sharing, setSharing] = useState(false);
  const referralCode = data?.referralCode || '';
  const referralUrl = shareCode ? `https://www.mediveu.site/?ref=${encodeURIComponent(shareCode)}` : '';
  const apkUrl = getAndroidUpdateState().apkUrl || 'https://github.com/salauddeen680/Mediveuerp/releases/latest';
  const shareMessage = `Join MEDIVEU ERP with my referral: ${referralUrl}\nDownload the Android app: ${apkUrl}`;
  const verified = Number(data?.verified || 0);
  const joinedPoints = Number(data?.joinedPoints || 0);
  const progressCount = verified > 0 ? ((verified - 1) % 3) + 1 : 0;
  const rewardDaysEarned = (Number(data?.rewardMonthsEarned) || 0) * 30;
  const referrals = Array.isArray(data?.referrals) ? data.referrals.filter(Boolean) : [];

  const copy = async (value, message) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(message);
    } catch {
      showToast('Clipboard access is unavailable in this browser.', 'error');
    }
  };

  const share = async () => {
    setShareOpen(true);
    setShareCode('');
    setShareError('');
    setSharing(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch(apiUrl('/api/referral-dashboard'), {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate' }),
      });
      const result = await parseApiResponse(response, 'Referral service returned an invalid response.');
      if (!response.ok) throw new Error(result.error || 'Could not prepare your referral link.');
      setShareCode(result.sharedCode);
      void mutate();
    } catch (error) {
      setShareError(error.message || 'Could not prepare your referral link.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <PageHeader title="Referral rewards" subtitle="Invite store owners and earn subscription time after their verified paid plan purchase." icon={<Gift size={20} />} />
      {userData?.role !== 'owner' ? (
        <Card role="status" className="p-5 text-sm text-slate-300">Referral rewards are available to store owners.</Card>
      ) : (
        <>
          <Card className="p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Your unique referral code</div>
                <p className="mt-2 break-all font-mono text-xl font-bold tracking-wide text-white" aria-label={`Referral code ${referralCode}`}>{referralCode}</p>
                <p className="mt-2 text-sm text-slate-400">Share this link with a new store owner. Their signup is tracked immediately; subscription rewards are counted after a verified purchase.</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button variant="secondary" onClick={() => copy(referralCode, 'Referral code copied.')} aria-label="Copy referral code" disabled={!referralCode}><Copy size={16} /> Copy code</Button>
                <Button onClick={share} aria-label="Share referral link" disabled={!referralCode}><Share2 size={16} /> Share</Button>
              </div>
            </div>
          </Card>
          {error && <Card role="alert" className="border-red-500/30 p-4 text-sm text-red-200">{error.message}</Card>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-5"><p className="text-sm text-slate-400">Total referrals</p><p className="mt-2 text-3xl font-bold text-white">{isLoading ? '—' : data?.total || 0}</p></Card>
            <Card className="p-5"><p className="text-sm text-slate-400">Referral points</p><p className="mt-2 text-3xl font-bold text-white">{isLoading ? '—' : joinedPoints}</p><p className="mt-1 text-xs text-slate-500">Points for referred signups</p></Card>
            <Card className="p-5"><p className="text-sm text-slate-400">Verified rewards</p><p className="mt-2 text-3xl font-bold text-white">{isLoading ? '—' : verified}</p><p className="mt-1 text-xs text-slate-500">Verified paid plan purchases</p></Card>
            <Card className="p-5"><p className="text-sm text-slate-400">Subscription time earned</p><p className="mt-2 text-3xl font-bold text-white">{isLoading ? '—' : `${rewardDaysEarned} days`}</p><p className="mt-1 text-xs text-slate-500">{Number(data?.rewardMonthsApplied) || 0} months applied to your account</p></Card>
          </div>
          <Card className="p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-white">Progress to your next free month</h2>
                <p className="mt-1 text-sm text-slate-300">
                  {isLoading ? '—' : `${progressCount} / 3 paid referrals towards 1 Month Free Subscription`}
                </p>
              </div>
              <span className="inline-flex w-fit items-center rounded-full bg-brand-green/10 px-3 py-1 text-sm font-semibold text-brand-green">+30 days</span>
            </div>
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Paid referrals toward one free month" aria-valuemin={0} aria-valuemax={3} aria-valuenow={isLoading ? 0 : progressCount}>
              <div className="h-full rounded-full bg-brand-green transition-[width] duration-500" style={{ width: `${isLoading ? 0 : (progressCount / 3) * 100}%` }} />
            </div>
            <p className="mt-3 text-xs text-slate-400">Every 3 verified paid plan purchases using your code automatically adds 30 days to your store subscription.</p>
          </Card>
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-2"><ShieldCheck size={18} className="text-brand-green" /><h2 className="font-bold text-white">Your Referrals</h2></div>
            {isLoading ? <p className="mt-4 text-sm text-slate-400" role="status">Loading referral activity…</p> : referrals.length ? (
              <ul className="mt-4 divide-y divide-white/[0.07]">
                {referrals.map((referral, index) => {
                  const referralId = String(referral?.id || `referral-${index}`);
                  const subscribed = ['subscribed', 'verified', 'claimed'].includes(referral?.status);
                  const joinedDate = referral?.createdAt ? new Date(referral.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Date unavailable';
                  return (
                    <li key={referralId} className="flex flex-col gap-2 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{referral?.name || referral?.email || 'Former User'}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-300">{referral?.storeName || 'Store unavailable'}</p>
                        <p className="mt-0.5 text-xs text-slate-300">{subscribed ? 'Paid subscription verified' : 'Signed up — subscription pending'}</p>
                        <p className="mt-0.5 break-all text-xs text-slate-400">{referral?.email || 'Email unavailable'} · {joinedDate}</p>
                      </div>
                      <span className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${subscribed ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>
                        {subscribed && <Check size={13} />}{subscribed ? 'Successful / Claimed' : 'Pending'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="mt-4 text-sm text-slate-400">No referrals yet. Share your code to get started.</p>}
          </Card>
        </>
      )}
      <Modal isOpen={shareOpen} onClose={() => setShareOpen(false)} title="Share your referral" size="sm">
        {sharing ? <p role="status" className="text-sm text-slate-300">Preparing your link…</p> : shareError ? <p role="alert" className="text-sm text-red-200">{shareError}</p> : shareCode && <div className="flex flex-col gap-3">
          <p className="break-all text-sm text-slate-300">{referralUrl}</p>
          <p className="text-sm text-slate-400">The invitation and Android download links will be included. This code is valid for five days and one signup.</p>
          <a className="rounded-xl bg-brand-green px-4 py-3 text-center text-sm font-bold text-ink-950" href={`https://wa.me/?text=${encodeURIComponent(shareMessage)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
          <a className="rounded-xl bg-white/10 px-4 py-3 text-center text-sm font-semibold text-white" href={`sms:?body=${encodeURIComponent(shareMessage)}`}>Share via SMS</a>
          <Button variant="secondary" onClick={() => copy(shareMessage, 'Invitation copied.')}><Copy size={16} /> Copy link</Button>
        </div>}
      </Modal>
    </div>
  );
}
