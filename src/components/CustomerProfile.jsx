import React, { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { storeCollection } from '../lib/storeAccess';
import { formatDate, formatMoney, toNumber } from '../lib/format';
import { Button, Card, PageHeader } from './ui';

export default function CustomerProfile({ user, customer, onBack, onLedger }) {
  const [bills, setBills] = useState([]);
  const [transactions, setTransactions] = useState([]);
  useEffect(() => {
    if (!user?.storeId || !customer?.id) return undefined;
    let active = true;
    const onReadError = (label) => (error) => console.warn(`Customer ${label} read failed:`, error?.code || error?.message);
    getDocs(query(storeCollection(user.storeId, 'bills'), where('customerId', '==', customer.id)))
      .then((snapshot) => { if (active) setBills(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }))); })
      .catch(onReadError('bills'));
    getDocs(query(storeCollection(user.storeId, 'transactions'), where('customerId', '==', customer.id)))
      .then((snapshot) => { if (active) setTransactions(snapshot.docs.map((entry) => entry.data())); })
      .catch(onReadError('ledger'));
    return () => { active = false; };
  }, [user?.storeId, customer?.id]);
  const finalized = bills.filter((bill) => bill.status !== 'draft' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType));
  const spend = finalized.reduce((sum, bill) => sum + toNumber(bill.totals?.grandTotal ?? bill.total), 0);
  const balance = transactions.reduce((sum, entry) => sum + (entry.type === 'DEBIT' ? toNumber(entry.amount) : -toNumber(entry.amount)), 0);
  return <section className="space-y-4"><PageHeader title={customer.name || 'Customer profile'} subtitle={`${customer.phone || 'No phone'} · Customer relationship overview`} actions={<><Button variant="secondary" onClick={onBack}>Back</Button><Button onClick={onLedger}>Open Khata ledger</Button></>} /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Lifetime spend', formatMoney(spend)], ['Visits', String(finalized.length)], ['Pending udhaari', formatMoney(Math.max(0, balance))], ['Loyalty points', String(Math.max(0, Number(customer.loyaltyPoints || 0)))]].map(([label, value]) => <Card key={label}><p className="text-xs uppercase tracking-wide text-slate-400">{label}</p><p className="mt-2 text-xl font-bold text-white">{value}</p></Card>)}</div><Card><h2 className="mb-3 font-bold text-white">Bill history</h2><div className="divide-y divide-white/10">{finalized.sort((a, b) => String(b.invoiceDetails?.date || '').localeCompare(String(a.invoiceDetails?.date || ''))).map((bill) => <div key={bill.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="font-semibold text-white">{bill.invoiceDetails?.invoiceNumber || 'Invoice'}</p><p className="text-xs text-slate-400">{formatDate(bill.invoiceDetails?.date || bill.createdAt)} · {bill.invoiceDetails?.paymentMode || '—'}</p></div><span className="font-semibold text-white">{formatMoney(bill.totals?.grandTotal ?? bill.total)}</span></div>)}{!finalized.length && <p className="py-4 text-sm text-slate-400">No finalized bills for this customer yet.</p>}</div></Card></section>;
}
