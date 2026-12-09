import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, getDocs, serverTimestamp } from 'firebase/firestore';
import { MessageCircle, Plus } from 'lucide-react';
import { storeCollection } from '../lib/storeAccess';
import { readableFirebaseError } from '../lib/firebaseError';
import { formatMoney, todayISO } from '../lib/format';
import { balanceByParty, indianWhatsAppNumber } from '../lib/khata';
import { Button, Card, Field, Modal, PageHeader } from './ui';

const EMPTY_ENTRY = { type: 'DEBIT', amount: '', mode: 'Cash', date: '', note: '' };

function reminderLink(party, storeName) {
  const phone = indianWhatsAppNumber(party.phone);
  if (!phone || party.balance <= 0) return '';
  const message = party.kind === 'supplier'
    ? `Namaste ${party.name}, ${storeName} ke records mein aapko ${formatMoney(party.balance)} dena baaki hai. Please share payment details. Dhanyavaad!`
    : `Namaste ${party.name}, ${storeName} se aapko vinamra reminder: aapka pending balance ${formatMoney(party.balance)} hai. Kindly clear the due at your convenience. Dhanyavaad!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export default function Khata({ user, storeName, canEdit, showToast }) {
  const [customers, setCustomers] = useState(null);
  const [suppliers, setSuppliers] = useState(null);
  const [transactions, setTransactions] = useState(null);
  const [supplierTransactions, setSupplierTransactions] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [entry, setEntry] = useState(EMPTY_ENTRY);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setCustomers(null);
    setSuppliers(null);
    setTransactions(null);
    setSupplierTransactions(null);
    setLoadError('');
    const load = (name, set) => getDocs(storeCollection(user.storeId, name))
      .then((snapshot) => { if (!cancelled) set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }))); })
      .catch((error) => { if (!cancelled) setLoadError(readableFirebaseError(error, 'Khata records could not be loaded.')); });
    load('customers', setCustomers);
    load('suppliers', setSuppliers);
    load('transactions', setTransactions);
    load('supplier_transactions', setSupplierTransactions);
    return () => { cancelled = true; };
  }, [user.storeId, reloadKey]);

  const parties = useMemo(() => {
    const customerBalances = balanceByParty(transactions || [], 'customerId');
    const supplierBalances = balanceByParty(supplierTransactions || [], 'supplierId');
    return [
      ...(customers || []).map((party) => ({ ...party, kind: 'customer', balance: customerBalances.get(party.id) || 0 })),
      ...(suppliers || []).map((party) => ({ ...party, kind: 'supplier', balance: supplierBalances.get(party.id) || 0 })),
    ];
  }, [customers, suppliers, transactions, supplierTransactions]);
  const ready = customers !== null && suppliers !== null && transactions !== null && supplierTransactions !== null && !loadError;
  const totals = parties.reduce((result, party) => {
    result[party.kind] += Math.max(0, party.balance);
    return result;
  }, { customer: 0, supplier: 0 });
  const visible = parties.filter((party) => {
    const matches = `${party.name || ''} ${party.phone || ''}`.toLowerCase().includes(search.trim().toLowerCase());
    return matches && (filter === 'all' || (filter === 'pending' ? party.balance > 0 : party.balance <= 0));
  });

  const save = async (event) => {
    event.preventDefault();
    const amount = Number(entry.amount);
    if (!selected || !Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7 || saving) return;
    setSaving(true);
    try {
      const supplier = selected.kind === 'supplier';
      const partyField = supplier ? 'supplier' : 'customer';
      const description = entry.type === 'DEBIT' ? (supplier ? 'Supplier credit' : 'Udhaari given') : (supplier ? 'Payment made' : 'Payment received');
      await addDoc(storeCollection(user.storeId, supplier ? 'supplier_transactions' : 'transactions'), {
        [`${partyField}Id`]: selected.id,
        [`${partyField}Name`]: selected.name || '',
        type: entry.type,
        amount,
        paymentMode: entry.mode,
        date: entry.date,
        description: `${description} (${entry.mode})${entry.note.trim() ? ` · ${entry.note.trim()}` : ''}`,
        timestamp: serverTimestamp(),
      });
      setSelected(null);
      setReloadKey((key) => key + 1);
      showToast('Khata entry saved');
    } catch (error) {
      showToast(readableFirebaseError(error, 'The khata entry could not be saved.'), 'error');
    } finally { setSaving(false); }
  };

  return <div className="mx-auto max-w-5xl">
    <PageHeader title="Khata / Udhaari" subtitle="Customer dues and supplier balances in one place" />
    {loadError && <p role="alert" className="mb-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{loadError}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Card><p className="text-sm text-slate-400">Total you will get · Customer udhaari</p><p className="mt-2 text-2xl font-bold text-brand-green">{ready ? formatMoney(totals.customer) : '—'}</p></Card>
      <Card><p className="text-sm text-slate-400">Total you will give · Supplier baaki</p><p className="mt-2 text-2xl font-bold text-red-300">{ready ? formatMoney(totals.supplier) : '—'}</p></Card>
    </div>
    <div className="my-5 flex flex-col gap-3 sm:flex-row">
      <Field label="Search customers or suppliers" value={search} onChange={(event) => setSearch(event.target.value)} className="flex-1" placeholder="Name or phone" />
      <Field as="select" label="Balance filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All</option><option value="pending">Pending Due</option><option value="settled">Settled</option></Field>
    </div>
    <div className="flex flex-col gap-3">
      {!ready && !loadError && <p role="status" className="text-sm text-slate-400">Loading balances…</p>}
      {ready && visible.length === 0 && <Card className="text-sm text-slate-400">No matching customers or suppliers. Add them from the Customers or Suppliers section.</Card>}
      {ready && visible.map((party) => {
        const link = reminderLink(party, storeName);
        return <Card key={`${party.kind}-${party.id}`} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><h2 className="break-words font-semibold text-white">{party.name}</h2><p className="text-sm text-slate-400">{party.kind === 'customer' ? 'Customer' : 'Supplier'}{party.phone ? ` · ${party.phone}` : ''}</p></div>
          <div className="flex flex-wrap items-center gap-3"><span className={`font-bold ${party.balance > 0 ? party.kind === 'customer' ? 'text-brand-green' : 'text-red-300' : 'text-slate-400'}`}>{party.balance > 0 ? formatMoney(party.balance) : 'Settled'}</span>
            {canEdit && <Button variant="secondary" onClick={() => { setEntry({ ...EMPTY_ENTRY, date: todayISO() }); setSelected(party); }}><Plus size={16} /> Add entry</Button>}
            {link && <a className="btn-secondary" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Send WhatsApp reminder to ${party.name}`}><MessageCircle size={16} /> Reminder</a>}
          </div>
        </Card>;
      })}
    </div>
    <Modal isOpen={Boolean(selected)} onClose={() => !saving && setSelected(null)} title={`Add entry · ${selected?.name || ''}`} size="sm" dismissible={!saving}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field as="select" label="Entry type" value={entry.type} onChange={(event) => setEntry({ ...entry, type: event.target.value })}><option value="DEBIT">{selected?.kind === 'supplier' ? 'Credit / supplier baaki' : 'Credit / udhaari given'}</option><option value="CREDIT">{selected?.kind === 'supplier' ? 'Payment made / jama' : 'Payment received / jama'}</option></Field>
        <Field label="Amount (₹)" type="number" min="0.01" step="0.01" inputMode="decimal" required value={entry.amount} onChange={(event) => setEntry({ ...entry, amount: event.target.value })} />
        <Field as="select" label="Payment mode" value={entry.mode} onChange={(event) => setEntry({ ...entry, mode: event.target.value })}><option>Cash</option><option>UPI</option><option>Bank</option></Field>
        <Field label="Date" type="date" required value={entry.date} onChange={(event) => setEntry({ ...entry, date: event.target.value })} />
        <Field label="Note (optional)" maxLength={500} value={entry.note} onChange={(event) => setEntry({ ...entry, note: event.target.value })} />
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save entry'}</Button>
      </form>
    </Modal>
  </div>;
}
