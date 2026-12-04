import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { storeCollection } from '../lib/storeAccess';
import { IndianRupee, FileText, Package, Users, AlertTriangle, ArrowRight, Plus, ShieldCheck, Clock } from 'lucide-react';
import { Card, Button, Badge, cn } from './ui';
import { formatMoney, formatDate, toMillis, toNumber } from '../lib/format';
import { useSubscriptionTimer } from '../lib/plan';
import { staffDisplayName, isFirebaseUid } from '../lib/staffIdentity';

const DAY = 86400000;

function Stat({ icon: Icon, label, value, sub, tone }) {
  return (
    <Card className="p-4 md:p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</span>
        <span className={cn('w-9 h-9 rounded-xl flex items-center justify-center', tone)}><Icon size={18} /></span>
      </div>
      <div className="text-2xl md:text-3xl font-extrabold text-white mt-3 tabular">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </Card>
  );
}

function PlanBanner({ userData, go }) {
  const { plan, status, expiryLabel, timeLeft, isUrgent } = useSubscriptionTimer(userData);
  const danger = isUrgent || timeLeft.isExpired || status !== 'Active';
  return (
    <Card className={cn('p-4 md:p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between', danger && 'border-red-500/40 bg-red-950/30')}>
      <div className="flex items-center gap-3">
        <span className={cn('w-11 h-11 rounded-xl flex items-center justify-center shrink-0', danger ? 'bg-red-500/15 text-red-300' : 'bg-brand-green/15 text-brand-green')}>
          {danger ? <AlertTriangle size={20} /> : <ShieldCheck size={20} />}
        </span>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-white">{plan}</span>
            <Badge tone={status === 'Active' ? 'success' : 'danger'}>{status}</Badge>
          </div>
          <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <Clock size={12} aria-hidden="true" />
            {timeLeft.isExpired ? <span>Plan expired</span> : (
              <span className="font-mono font-semibold tabular text-brand-sky" aria-label={`${timeLeft.days} days, ${timeLeft.hours} hours, ${timeLeft.minutes} minutes and ${timeLeft.seconds} seconds remaining`}>
                {timeLeft.days}d : {String(timeLeft.hours).padStart(2, '0')}h : {String(timeLeft.minutes).padStart(2, '0')}m : {String(timeLeft.seconds).padStart(2, '0')}s
              </span>
            )}
            <span>· valid till {expiryLabel}</span>
          </div>
        </div>
      </div>
      <Button variant={danger ? 'primary' : 'secondary'} onClick={() => go('plans')}>Upgrade <ArrowRight size={16} /></Button>
    </Card>
  );
}

export default function Dashboard({ userData = {}, data = {}, go = () => {}, canViewReportsAndGst = true }) {
  const [members, setMembers] = useState([]);
  const [profitStart, setProfitStart] = useState(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`);
  const [profitEnd, setProfitEnd] = useState(new Date().toISOString().slice(0, 10));
  const [alertFilter, setAlertFilter] = useState('expired');
  useEffect(() => {
    if (userData.role !== 'owner' || !userData.storeId) {
      setMembers([]);
      return undefined;
    }
    return onSnapshot(collection(db, 'stores', userData.storeId, 'members'), (snapshot) => {
      setMembers(snapshot.docs.map((member) => ({ id: member.id, ...member.data() })));
    });
  }, [userData.role, userData.storeId]);
  const bills = Array.isArray(data?.bills) ? data.bills.filter(Boolean) : [];
  const inventory = Array.isArray(data?.inventory) ? data.inventory.filter(Boolean) : [];
  const customers = Array.isArray(data?.customers) ? data.customers.filter(Boolean) : [];

  const stats = useMemo(() => {
    const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    const t0 = startToday.getTime();
    const monthStart = new Date(startToday.getFullYear(), startToday.getMonth(), 1).getTime();
    let today = 0; let month = 0; let total = 0;
    const days = Array.from({ length: 7 }, (_, i) => ({ t: t0 - (6 - i) * DAY, v: 0 }));
    bills.forEach((b) => {
      if (b.status === 'draft' || ['estimate', 'proforma'].includes(b.invoiceDetails?.docType)) return;
      const amt = toNumber(b.totals?.grandTotal ?? b.total);
      const invoiceDate = b.invoiceDetails?.date || b.invoiceDetails?.invoiceDate;
      const dateParts = typeof invoiceDate === 'string' && invoiceDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const ts = toMillis(b.createdAt) || (dateParts
        ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])).getTime()
        : toMillis(invoiceDate));
      total += amt;
      if (ts >= t0) today += amt;
      if (ts >= monthStart) month += amt;
      const idx = Math.floor((ts - days[0].t) / DAY);
      if (idx >= 0 && idx < 7) days[idx].v += amt;
    });
    const now = Date.now();
    const lowStock = inventory.filter((i) => toNumber(i.qty ?? i.stock) <= toNumber(i.minStock ?? i.minQty ?? 10));
    const expiryDays = (item) => { const expiry = toMillis(item.expiryDate); return expiry ? Math.ceil((expiry - now) / DAY) : null; };
    const expired = inventory.filter((item) => expiryDays(item) !== null && expiryDays(item) <= 0);
    const expiring30 = inventory.filter((item) => expiryDays(item) > 0 && expiryDays(item) <= 30);
    const expiring60to90 = inventory.filter((item) => expiryDays(item) > 30 && expiryDays(item) <= 90);
    const expiring = [...expired, ...expiring30, ...expiring60to90];
    const recent = [...bills].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)).slice(0, 6);
    return { today, month, total, days, lowStock, expired, expiring30, expiring60to90, expiring, recent };
  }, [bills, inventory]);
  const profitSummaries = useMemo(() => {
    const localKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const recordKey = (record) => {
      const raw = record.invoiceDetails?.date || record.date || record.createdAt;
      const date = raw?.toDate ? raw.toDate() : raw?.seconds ? new Date(raw.seconds * 1000) : new Date(raw || 0);
      return Number.isNaN(date.getTime()) ? '' : localKey(date);
    };
    const itemById = new Map(inventory.map((item) => [item.id, item]));
    const summarize = (start, end) => {
      const rangeBills = bills.filter((bill) => bill.status !== 'draft' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType) && recordKey(bill) >= start && recordKey(bill) <= end);
      const rangeExpenses = (data.expenses || []).filter((expense) => recordKey(expense) >= start && recordKey(expense) <= end);
      const grossSales = rangeBills.reduce((sum, bill) => sum + toNumber(bill.totals?.grandTotal ?? bill.total), 0);
      const itemProfit = rangeBills.reduce((sum, bill) => sum + (bill.items || bill.lineItems || []).reduce((lineTotal, line) => {
        const item = itemById.get(line.inventoryId || line.productId || line.id) || {};
        const qty = toNumber(line.qty ?? line.quantity);
        const sales = toNumber(line.taxableValue ?? line.amount ?? line.total ?? (qty * toNumber(line.rate ?? line.price ?? line.sellingPrice)));
        const cost = toNumber(line.purchasePrice ?? line.costPrice ?? line.purchaseRate ?? item.purchasePrice ?? item.costPrice ?? item.purchaseRate);
        return lineTotal + sales - cost * qty;
      }, 0), 0);
      const expensesTotal = rangeExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
      return { grossSales, itemProfit, expensesTotal, net: itemProfit - expensesTotal };
    };
    const today = localKey(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    return { today: summarize(today, today), month: summarize(monthStart, today), custom: summarize(profitStart, profitEnd) };
  }, [bills, data.expenses, inventory, profitEnd, profitStart]);

  const workerSummary = (() => {
    const staff = new Map(members
      .filter((member) => member.status === 'active' && ['owner', 'manager', 'worker', 'accountant'].includes(member.role))
      .map((member) => [member.id, member]));
    bills.forEach((bill) => {
      const uid = bill.createdByUid || bill.createdBy || '';
      if (!uid) return;
      if (!staff.has(uid)) staff.set(uid, {
        id: uid,
        role: bill.createdByRole || (uid === userData.ownerUid || uid === userData.storeId ? 'owner' : 'worker'),
        name: isFirebaseUid(bill.createdByName) ? '' : bill.createdByName,
        email: bill.createdByEmail || '',
        status: 'active',
      });
    });
    return [...staff.values()].map((member) => {
      const finalized = bills.filter((bill) => (bill.createdByUid || bill.createdBy) === member.id
        && bill.status !== 'draft' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType));
      return {
        ...member,
        billCount: finalized.length,
        finalizedCount: finalized.length,
        billedAmount: finalized.reduce((sum, bill) => sum + toNumber(bill.totals?.grandTotal ?? bill.total), 0),
      };
    }).sort((a, b) => b.billedAmount - a.billedAmount || String(a.email || a.id).localeCompare(String(b.email || b.id)));
  })();
  const max = Math.max(1, ...stats.days.map((d) => d.v));
  const activeAlerts = alertFilter === 'expired' ? stats.expired : alertFilter === 'expiring30' ? stats.expiring30 : alertFilter === 'expiring60to90' ? stats.expiring60to90 : stats.lowStock;
  const storeName = userData?.settings?.general?.storeName;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-400">Welcome back</p>
          <h1 className="text-2xl md:text-3xl font-extrabold text-white text-balance">{storeName || 'Your Store'}</h1>
        </div>
        <Button onClick={() => go('billing')}>{userData?.role === 'accountant' || userData?.permissions?.canCreateBill === false ? <><FileText size={16} /> View billing</> : <><Plus size={16} /> New Bill</>}</Button>
      </div>

      {userData?.role === 'owner' && <PlanBanner userData={userData} go={go} />}

      {userData?.role === 'owner' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] p-5 pb-4">
            <div>
              <h2 className="font-bold text-white">Worker activity</h2>
              <p className="mt-1 text-xs text-slate-400">All active staff · finalized bills and billed totals</p>
            </div>
            <Badge tone="info">{workerSummary.length} workers</Badge>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {workerSummary.map((worker) => (
              <div key={worker.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{staffDisplayName({ name: worker.name || worker.displayName, email: worker.email, role: worker.role })}</p>
                  <p className="mt-1 text-xs text-slate-400">{worker.billCount} bills created · {worker.finalizedCount} finalized</p>
                </div>
                <p className="text-sm font-bold tabular text-brand-green">{formatMoney(worker.billedAmount)}</p>
              </div>
            ))}
            {!workerSummary.length && <p className="px-5 py-6 text-center text-sm text-slate-500">No active workers yet.</p>}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {canViewReportsAndGst && <Stat icon={IndianRupee} label="Today" value={formatMoney(stats.today)} sub={`Month ${formatMoney(stats.month)}`} tone="bg-brand-green/15 text-brand-green" />}
        <Stat icon={FileText} label="Invoices" value={bills.length} sub={canViewReportsAndGst ? `Lifetime ${formatMoney(stats.total)}` : undefined} tone="bg-brand-blue/15 text-brand-sky" />
        <Stat icon={Package} label="Products" value={inventory.length} sub={`${stats.lowStock.length} low stock`} tone="bg-amber-500/15 text-amber-300" />
        <Stat icon={Users} label="Customers" value={customers.length} tone="bg-fuchsia-500/15 text-fuchsia-300" />
      </div>

      {canViewReportsAndGst && <Card className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-bold text-white">True net profit</h2><p className="mt-1 text-xs text-slate-400">Estimated item margin less recorded expenses</p></div><div className="flex flex-wrap gap-2"><label className="text-xs text-slate-400">From<input aria-label="Profit range start date" type="date" value={profitStart} onChange={(event) => setProfitStart(event.target.value)} className="ml-2 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-white" /></label><label className="text-xs text-slate-400">To<input aria-label="Profit range end date" type="date" value={profitEnd} onChange={(event) => setProfitEnd(event.target.value)} className="ml-2 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-white" /></label></div></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{[['Today', profitSummaries.today], ['This Month', profitSummaries.month], ['Custom Range', profitSummaries.custom]].map(([label, summary]) => <div key={label} className="rounded-lg border border-slate-700 bg-slate-900/60 p-3"><p className="text-xs font-semibold text-slate-400">{label}</p><p className="mt-1 text-xl font-black text-emerald-300">{formatMoney(summary.net)}</p><p className="mt-1 text-xs leading-relaxed text-slate-500">Sales {formatMoney(summary.grossSales)} · Item profit {formatMoney(summary.itemProfit)} · Expenses {formatMoney(summary.expensesTotal)}</p></div>)}</div>
      </Card>}

      <div className="grid lg:grid-cols-3 gap-4">
        {canViewReportsAndGst && <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-white">Sales: last 7 days</h2>
            <span className="text-xs text-slate-400 tabular">{formatMoney(stats.days.reduce((a, d) => a + d.v, 0))}</span>
          </div>
          <div className="flex items-end gap-2 sm:gap-4 h-44" role="img" aria-label="Bar chart of sales for the last 7 days">
            {stats.days.map((d) => (
              <div key={d.t} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[10px] text-slate-500 tabular hidden sm:block">{d.v ? Math.round(d.v) : ''}</span>
                <div className="w-full rounded-t-lg bg-brand-gradient opacity-90 min-h-[4px]" style={{ height: `${(d.v / max) * 100}%` }} />
                <span className="text-[11px] text-slate-400">{new Date(d.t).toLocaleDateString('en-IN', { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
        </Card>}

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-white">Stock alerts</h2>
            {userData?.role !== 'accountant' && <button onClick={() => go('inventory')} className="text-xs text-brand-sky hover:underline">View stock</button>}
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Filter stock alerts">
            {[["expired", "Expired", stats.expired.length], ["expiring30", "30 days", stats.expiring30.length], ["expiring60to90", "60–90 days", stats.expiring60to90.length], ["lowStock", "Low / Out", stats.lowStock.length]].map(([key, label, count]) => <button key={key} type="button" aria-pressed={alertFilter === key} onClick={() => setAlertFilter(key)} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${alertFilter === key ? 'border-brand-sky bg-brand-sky/15 text-white' : 'border-slate-700 text-slate-400'}`}>{label} · {count}</button>)}
          </div>
          <ul className="space-y-2 max-h-48 overflow-y-auto">
            {activeAlerts.slice(0, 8).map((item) => <li key={`${alertFilter}-${item.id}`} className="flex items-center justify-between gap-2 text-sm"><span className="truncate text-slate-200">{item.name}</span>{alertFilter === 'lowStock' ? <Badge tone="warning">Qty {item.qty ?? item.stock ?? 0}</Badge> : <Badge tone={alertFilter === 'expired' ? 'danger' : 'warning'}>{alertFilter === 'expired' ? 'Expired' : `Exp ${formatDate(item.expiryDate, { month: 'short', day: 'numeric' })}`}</Badge>}</li>)}
            {!activeAlerts.length && <li className="text-sm text-slate-500">No {alertFilter === 'lowStock' ? 'low-stock items' : 'products in this expiry range'}.</li>}
          </ul>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between p-5 pb-3">
          <h2 className="font-bold text-white">Recent invoices</h2>
          {userData?.role !== 'worker' && <button onClick={() => go('reports')} className="text-xs text-brand-sky hover:underline">All reports</button>}
        </div>
        <ul className="divide-y divide-white/5">
          {stats.recent.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{b.buyerDetails?.name || 'Cash Customer'}</div>
                <button onClick={() => go('billing', b)} className="text-sm text-brand-sky hover:underline">{b.invoiceDetails?.invoiceNumber || 'Open invoice'} · {b.status === 'draft' ? 'Draft' : formatDate(b.createdAt || b.invoiceDetails?.date)}</button>
              </div>
              {canViewReportsAndGst && <span className="text-sm font-bold text-white tabular">{formatMoney(b.totals?.grandTotal)}</span>}
            </li>
          ))}
          {!stats.recent.length && <li className="px-5 py-8 text-center text-sm text-slate-500">No invoices yet. Create your first bill.</li>}
        </ul>
      </Card>
    </div>
  );
}
