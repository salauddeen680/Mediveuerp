import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { storeCollection } from '../lib/storeAccess';
import { IndianRupee, FileText, Package, Users, AlertTriangle, ArrowRight, Plus, ShieldCheck, Clock } from 'lucide-react';
import { Card, Button, Badge, cn } from './ui';
import { formatMoney, formatDate, toMillis, toNumber } from '../lib/format';
import { useSubscriptionTimer } from '../lib/plan';
import { staffDisplayName, isFirebaseUid } from '../lib/staffIdentity';
import DailyClosingReport from './DailyClosingReport';

const DAY = 86400000;

function Stat({ icon: Icon, label, value, sub, tone }) {
  return (
    <Card className="min-w-0 overflow-hidden p-4 md:p-5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</span>
        <span className={cn('w-9 h-9 rounded-xl flex items-center justify-center', tone)}><Icon size={18} /></span>
      </div>
      <div className="mt-3 min-w-0 break-words text-xl font-extrabold text-white tabular sm:text-2xl md:text-3xl">{value}</div>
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
  const [chartRange, setChartRange] = useState(7);
  useEffect(() => {
    if (userData.role !== 'owner' || !userData.storeId) {
      setMembers([]);
      return undefined;
    }
    let cancelled = false;
    getDocs(collection(db, 'stores', userData.storeId, 'members'))
      .then((snapshot) => {
        if (!cancelled) setMembers(snapshot.docs.map((member) => ({ id: member.id, ...member.data() })));
      })
      .catch((error) => {
        console.warn('Team members could not be loaded:', error?.code || error?.message);
        if (!cancelled) setMembers([]);
      });
    return () => { cancelled = true; };
  }, [userData.role, userData.storeId]);
  const bills = Array.isArray(data?.bills) ? data.bills.filter(Boolean) : [];
  const inventory = Array.isArray(data?.inventory) ? data.inventory.filter(Boolean) : [];
  const customers = Array.isArray(data?.customers) ? data.customers.filter(Boolean) : [];

  const stats = useMemo(() => {
    const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    const t0 = startToday.getTime();
    const monthStart = new Date(startToday.getFullYear(), startToday.getMonth(), 1).getTime();
    let today = 0; let month = 0; let total = 0;
    const days = Array.from({ length: 30 }, (_, i) => ({ t: t0 - (29 - i) * DAY, v: 0, profit: 0, expense: 0 }));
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
      if (idx >= 0 && idx < 30) {
        days[idx].v += amt;
        days[idx].profit += (b.items || b.lineItems || []).reduce((sum, line) => {
          const item = inventory.find((entry) => entry.id === (line.inventoryId || line.productId || line.id)) || {};
          const qty = toNumber(line.qty ?? line.quantity);
          const sales = toNumber(line.taxableValue ?? line.amount ?? line.total ?? qty * toNumber(line.rate ?? line.price ?? line.sellingPrice));
          const cost = toNumber(line.purchasePrice ?? line.costPrice ?? line.purchaseRate ?? item.purchasePrice ?? item.costPrice ?? item.purchaseRate);
          return sum + sales - cost * qty;
        }, 0);
      }
    });
    (data.expenses || []).forEach((expense) => {
      const ts = toMillis(expense.date) || toMillis(expense.createdAt);
      const idx = Math.floor((ts - days[0].t) / DAY);
      if (idx >= 0 && idx < 30) { days[idx].expense += toNumber(expense.amount); days[idx].profit -= toNumber(expense.amount); }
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
  }, [bills, inventory, data.expenses]);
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

  const ledgerBalance = (transactions, key) => {
    const balances = new Map();
    (transactions || []).forEach((entry) => {
      const amount = toNumber(entry.amount);
      if (!entry[key] || !['DEBIT', 'CREDIT'].includes(entry.type)) return;
      balances.set(entry[key], (balances.get(entry[key]) || 0) + (entry.type === 'DEBIT' ? amount : -amount));
    });
    return [...balances.values()].reduce((sum, amount) => sum + Math.max(0, amount), 0);
  };
  const receivable = ledgerBalance(data.customerTransactions, 'customerId');
  const payable = ledgerBalance(data.supplierTransactions, 'supplierId');
  const collectionSplit = (period) => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const month = todayKey.slice(0, 7);
    const split = { cash: 0, online: 0, due: 0 };
    bills.filter((bill) => bill.status !== 'draft' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType)).forEach((bill) => {
      const raw = bill.invoiceDetails?.date || bill.createdAt;
      const date = raw?.toDate ? raw.toDate() : raw?.seconds ? new Date(raw.seconds * 1000) : new Date(raw || 0);
      const key = Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      if (period === 'today' ? key !== todayKey : !key.startsWith(month)) return;
      const total = toNumber(bill.totals?.grandTotal ?? bill.total);
      const received = Math.min(total, Math.max(0, toNumber(bill.totals?.amountReceived ?? (bill.invoiceDetails?.paymentMode === 'Credit' ? 0 : total))));
      const mode = String(bill.invoiceDetails?.paymentMode || 'Cash').toLowerCase();
      if (/upi|online/.test(mode)) split.online += received;
      else if (!/credit|due/.test(mode)) split.cash += received;
      split.due += Math.max(0, total - received);
    });
    return split;
  };
  const todaySplit = collectionSplit('today');
  const monthSplit = collectionSplit('month');
  const chartDays = stats.days.slice(-chartRange);
  const maxChartValue = Math.max(1, ...chartDays.map((day) => day.v));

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
  const activeAlerts = alertFilter === 'expired' ? stats.expired : alertFilter === 'expiring30' ? stats.expiring30 : alertFilter === 'expiring60to90' ? stats.expiring60to90 : stats.lowStock;
  const storeName = userData?.settings?.general?.storeName;
  const canViewBalances = userData?.role === 'owner' || userData?.role === 'accountant' || userData?.permissions?.canManageKhata === true;

  return (
    <div className="min-w-0 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-400">Welcome back</p>
          <h1 className="text-2xl md:text-3xl font-extrabold text-white text-balance">{storeName || 'Your Store'}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {['owner', 'manager', 'accountant'].includes(userData?.role) && <DailyClosingReport activeStoreId={userData?.storeId} storeName={storeName || userData?.name} data={data} />}
          <Button className={userData?.role === 'accountant' || userData?.permissions?.canCreateBill === false ? '' : 'hidden sm:inline-flex'} onClick={() => go('billing')}>{userData?.role === 'accountant' || userData?.permissions?.canCreateBill === false ? <><FileText size={16} /> View billing</> : <><Plus size={16} /> New Bill</>}</Button>
        </div>
      </div>

      {userData?.role === 'owner' && <PlanBanner userData={userData} go={go} />}

      {canViewBalances && <div className="grid gap-3 sm:grid-cols-2">
        <Card className="flex min-w-0 flex-col items-start justify-between gap-3 border-brand-sky/20 bg-brand-sky/[0.06] sm:flex-row sm:items-center"><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">To Collect</p><p className="mt-2 max-w-full break-words text-xl font-extrabold text-white sm:text-2xl">{formatMoney(receivable)}</p><p className="text-xs text-slate-400">Pending customer udhaari</p></div><Button variant="secondary" onClick={() => go('khata')}>Open Khata <ArrowRight size={15} /></Button></Card>
        <Card className="flex min-w-0 flex-col items-start justify-between gap-3 border-amber-400/20 bg-amber-500/[0.05] sm:flex-row sm:items-center"><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">To Pay</p><p className="mt-2 max-w-full break-words text-xl font-extrabold text-white sm:text-2xl">{formatMoney(payable)}</p><p className="text-xs text-slate-400">Pending supplier balance</p></div><Button variant="secondary" onClick={() => go('suppliers')}>Open suppliers <ArrowRight size={15} /></Button></Card>
      </div>}

      {canViewReportsAndGst && <Card className="min-w-0 p-4"><div className="flex min-w-0 flex-wrap items-center justify-between gap-3"><h2 className="font-bold text-white">Payment mode split</h2><div className="flex min-w-0 flex-wrap gap-2">{[['Today', todaySplit], ['This month', monthSplit]].map(([label, split]) => <div key={label} className="min-w-0 rounded-lg border border-white/10 px-3 py-2"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 break-words text-xs text-white">Cash {formatMoney(split.cash)} · UPI {formatMoney(split.online)} · Due {formatMoney(split.due)}</p></div>)}</div></div></Card>}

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
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4"><div><h2 className="font-bold text-white">Sales, profit &amp; expense trend</h2><p className="mt-1 text-xs text-slate-400">Estimated net profit uses recorded product costs and expenses.</p></div><div className="flex gap-2"><Button variant={chartRange === 7 ? 'primary' : 'secondary'} onClick={() => setChartRange(7)}>7 days</Button><Button variant={chartRange === 30 ? 'primary' : 'secondary'} onClick={() => setChartRange(30)}>30 days</Button></div></div>
          <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-300"><span>Sales {formatMoney(chartDays.reduce((sum, day) => sum + day.v, 0))}</span><span>Net profit {formatMoney(chartDays.reduce((sum, day) => sum + day.profit, 0))}</span><span>Expenses {formatMoney(chartDays.reduce((sum, day) => sum + day.expense, 0))}</span></div>
          <div className="flex h-44 items-end gap-1 sm:gap-2" role="img" aria-label={`Grouped bars of sales, net profit and expenses for the last ${chartRange} days`}>
            {chartDays.map((day, index) => <div key={day.t} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"><div className="flex h-[85%] w-full items-end justify-center gap-0.5">{[[day.v, 'bg-brand-sky'], [Math.max(0, day.profit), 'bg-brand-green'], [day.expense, 'bg-amber-400']].map(([value, color], key) => <div key={key} title={`${formatMoney(value)}`} className={`min-h-[2px] w-1/3 rounded-t-sm ${color}`} style={{ height: `${Math.max(2, value / maxChartValue * 100)}%` }} />)}</div><span className="min-h-4 whitespace-nowrap text-[9px] tabular-nums text-slate-400">{chartRange === 7 || index % 5 === 0 ? new Date(day.t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : ''}</span></div>)}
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
