import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, increment, query, serverTimestamp, updateDoc, where, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { storeCollection, storeDocument } from '../lib/storeAccess';
import { Button, Card, Field, PageHeader } from './ui';
import { formatMoney, toMillis, toNumber } from '../lib/format';
import { FileText, Plus, Trash2 } from 'lucide-react';
import UpiQrCode from './invoice-templates/UpiQrCode';
import DailyClosingReport from './DailyClosingReport';

const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Staff Salary', 'Transport', 'Packaging', 'Maintenance', 'Misc', 'Other'];
const METHODS = ['Cash', 'UPI', 'Bank'];
const dateInput = () => new Date().toISOString().slice(0, 10);
const dateOf = (entry) => {
  const value = entry.date || entry.createdAt;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const time = toMillis(value);
  return time ? new Date(time).toISOString().slice(0, 10) : dateInput();
};
const storePath = (storeId, name) => storeCollection(storeId, name);

function ExpenseBook({ storeId, expenses, showToast }) {
  const [form, setForm] = useState({ category: EXPENSE_CATEGORIES[0], amount: '', mode: 'Cash', date: dateInput(), note: '' });
  const [editingId, setEditingId] = useState('');
  const [period, setPeriod] = useState('today');
  const today = dateInput();
  const month = today.slice(0, 7);
  const visible = expenses.filter((row) => period === 'today' ? dateOf(row) === today : dateOf(row).startsWith(month));
  const totalToday = expenses.filter((row) => dateOf(row) === today).reduce((sum, row) => sum + toNumber(row.amount), 0);
  const totalMonth = expenses.filter((row) => dateOf(row).startsWith(month)).reduce((sum, row) => sum + toNumber(row.amount), 0);
  const categoryTotals = useMemo(() => visible.reduce((totals, row) => ({ ...totals, [row.category || 'Other']: (totals[row.category || 'Other'] || 0) + toNumber(row.amount) }), {}), [visible]);
  const submit = async (event) => {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) return showToast('Enter an expense amount greater than zero.', 'error');
    const payload = { category: form.category, amount, mode: form.mode, date: form.date, note: form.note.trim(), updatedAt: serverTimestamp() };
    try {
      if (editingId) await updateDoc(storeDocument(storeId, 'expenses', editingId), payload);
      else await addDoc(storePath(storeId, 'expenses'), { ...payload, createdAt: serverTimestamp() });
      setEditingId(''); setForm({ category: EXPENSE_CATEGORIES[0], amount: '', mode: 'Cash', date: dateInput(), note: '' });
      showToast(editingId ? 'Expense updated.' : 'Expense saved.');
    } catch { showToast('Expense could not be saved.', 'error'); }
  };
  const edit = (row) => { setEditingId(row.id); setForm({ category: row.category || 'Other', amount: String(row.amount || ''), mode: row.mode || 'Cash', date: dateOf(row), note: row.note || '' }); };
  const remove = async (id) => { if (!window.confirm('Delete this expense?')) return; try { await deleteDoc(storeDocument(storeId, 'expenses', id)); showToast('Expense deleted.'); } catch { showToast('Expense could not be deleted.', 'error'); } };
  return <div className="space-y-5">
    <PageHeader title="Expenses" subtitle="Track operating costs for this shop" />
    <div className="grid grid-cols-2 gap-3"><Card className="p-4"><p className="text-xs text-slate-400">Today</p><p className="mt-2 text-2xl font-bold text-white">{formatMoney(totalToday)}</p></Card><Card className="p-4"><p className="text-xs text-slate-400">This month</p><p className="mt-2 text-2xl font-bold text-white">{formatMoney(totalMonth)}</p></Card></div>
    <Card className="p-5"><h2 className="mb-4 font-bold text-white">{editingId ? 'Edit expense' : '+ Add expense'}</h2><form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={submit}>
      <Field as="select" label="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{EXPENSE_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</Field>
      <Field label="Amount (₹)" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
      <Field as="select" label="Payment mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>{METHODS.map((item) => <option key={item}>{item}</option>)}</Field>
      <Field label="Date" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      <Field label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      <div className="flex items-end gap-2"><Button type="submit"><Plus size={16} />{editingId ? 'Save changes' : 'Add expense'}</Button>{editingId && <Button type="button" variant="secondary" onClick={() => { setEditingId(''); setForm({ category: EXPENSE_CATEGORIES[0], amount: '', mode: 'Cash', date: dateInput(), note: '' }); }}>Cancel</Button>}</div>
    </form></Card>
    <Card className="overflow-hidden p-0"><div className="flex flex-wrap items-center justify-between gap-3 p-4"><h2 className="font-bold text-white">Expense ledger</h2><div className="flex gap-2"><Button variant={period === 'today' ? 'primary' : 'secondary'} onClick={() => setPeriod('today')}>Today</Button><Button variant={period === 'month' ? 'primary' : 'secondary'} onClick={() => setPeriod('month')}>This month</Button></div></div><div className="divide-y divide-white/5">{visible.sort((a,b) => dateOf(b).localeCompare(dateOf(a))).map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><p className="font-semibold text-white">{row.category} · {formatMoney(row.amount)}</p><p className="text-xs text-slate-400">{dateOf(row)} · {row.mode} {row.note ? `· ${row.note}` : ''}</p></div><div className="flex gap-2"><Button variant="secondary" onClick={() => edit(row)}>Edit</Button><Button variant="secondary" aria-label={`Delete ${row.category} expense`} onClick={() => remove(row.id)}><Trash2 size={15} /></Button></div></div>)}{!visible.length && <p className="p-6 text-center text-sm text-slate-400">No expenses in this period.</p>}</div><div className="flex flex-wrap gap-2 border-t border-white/10 p-4">{Object.entries(categoryTotals).map(([category, amount]) => <span key={category} className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300">{category}: {formatMoney(amount)}</span>)}</div></Card>
  </div>;
}

function Cashbook({ storeId, storeName, reportData, expenses, cashbook, bills, supplierTransactions, customerTransactions, showToast }) {
  const [form, setForm] = useState({ direction: 'in', amount: '', mode: 'Cash', note: '' });
  const [openingAmount, setOpeningAmount] = useState('');
  const today = dateInput();
  const todayExpenses = expenses.filter((entry) => dateOf(entry) === today);
  const todaySales = bills.filter((bill) => dateOf(bill) === today && bill.status !== 'draft' && bill.status !== 'void');
  const manualToday = cashbook.filter((entry) => dateOf(entry) === today);
  const todaySupplierPayments = supplierTransactions.filter((entry) => dateOf(entry) === today && entry.type === 'CREDIT');
  const todayCustomerReceipts = customerTransactions.filter((entry) => dateOf(entry) === today && entry.type === 'CREDIT' && /payment received/i.test(entry.description || ''));
  const rowMode = (row) => row.mode || row.paymentMode || row.invoiceDetails?.paymentMode || 'Cash';
  const rowAmount = (row) => {
    if (row.totals?.grandTotal != null || row.total != null) {
      const total = toNumber(row.totals?.grandTotal ?? row.total);
      if (rowMode(row) === 'Credit') return 0;
      return Math.max(0, total - toNumber(row.totals?.balanceDue ?? row.balanceDue));
    }
    return toNumber(row.amount);
  };
  const sumMode = (rows, mode) => rows.filter((row) => rowMode(row) === mode).reduce((sum, row) => sum + rowAmount(row), 0);
  const openingCash = manualToday.filter((entry) => entry.type === 'opening_cash').reduce((sum, entry) => sum + toNumber(entry.amount), 0);
  const ownerAdjustments = (mode) => manualToday.filter((entry) => entry.type === 'owner_in' || entry.type === 'owner_out').filter((entry) => rowMode(entry) === mode).reduce((sum, entry) => sum + (entry.type === 'owner_in' ? 1 : -1) * toNumber(entry.amount), 0);
  const refunds = (mode) => manualToday.filter((entry) => entry.type === 'cash_refund' && rowMode(entry) === mode).reduce((sum, entry) => sum + toNumber(entry.amount), 0);
  const todayCustomerReceiptTotal = todayCustomerReceipts.reduce((sum, row) => sum + toNumber(row.amount), 0);
  const todaySupplierPaymentTotal = todaySupplierPayments.reduce((sum, row) => sum + toNumber(row.amount), 0);
  const totalSales = METHODS.reduce((sum, mode) => sum + sumMode(todaySales, mode), 0) + todayCustomerReceiptTotal;
  const totalExpenses = todayExpenses.reduce((sum, row) => sum + toNumber(row.amount), 0);
  const totalOut = totalExpenses + todaySupplierPaymentTotal + METHODS.reduce((sum, mode) => sum + refunds(mode), 0);
  const save = async (event) => {
    event.preventDefault(); const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) return showToast('Enter an amount greater than zero.', 'error');
    try { await addDoc(storePath(storeId, 'cashbook'), { type: `owner_${form.direction}`, direction: form.direction, amount, mode: form.mode, note: form.note.trim(), date: today, createdAt: serverTimestamp() }); setForm({ ...form, amount: '', note: '' }); showToast('Cashbook adjustment recorded.'); }
    catch { showToast('Cashbook adjustment could not be saved.', 'error'); }
  };
  const saveOpening = async (event) => {
    event.preventDefault(); const amount = Number(openingAmount);
    if (!Number.isFinite(amount) || amount < 0) return showToast('Enter a valid opening cash amount.', 'error');
    try { await addDoc(storePath(storeId, 'cashbook'), { type: 'opening_cash', direction: 'in', amount, mode: 'Cash', date: today, createdAt: serverTimestamp() }); setOpeningAmount(''); showToast('Opening cash recorded.'); }
    catch { showToast('Opening cash could not be saved.', 'error'); }
  };
  const closing = (mode) => openingCash * (mode === 'Cash' ? 1 : 0) + sumMode(todaySales, mode) + (mode === 'Cash' ? todayCustomerReceiptTotal : 0) + ownerAdjustments(mode) - sumMode(todayExpenses, mode) - sumMode(todaySupplierPayments, mode) - refunds(mode);
  return <div className="space-y-5"><PageHeader title="Daily Cashbook" subtitle={`Live summary · ${today}`} actions={<DailyClosingReport activeStoreId={storeId} storeName={storeName} data={reportData} showToast={showToast} />} />
    <Card className="p-5"><h2 className="mb-3 font-bold text-white">Today&apos;s movement</h2><div className="grid grid-cols-2 gap-3 md:grid-cols-5"><div className="rounded-lg bg-white/5 p-3"><p className="text-xs text-slate-400">Opening Cash</p><p className="mt-1 font-bold text-white">{formatMoney(openingCash)}</p></div><div className="rounded-lg bg-white/5 p-3"><p className="text-xs text-slate-400">Total In · Sales + Khata</p><p className="mt-1 font-bold text-white">{formatMoney(totalSales)}</p></div><div className="rounded-lg bg-white/5 p-3"><p className="text-xs text-slate-400">Total Out · Expense + Supplier + Refund</p><p className="mt-1 font-bold text-white">{formatMoney(totalOut)}</p></div>{METHODS.map((mode) => <div key={mode} className="rounded-lg bg-white/5 p-3"><p className="text-xs text-slate-400">{mode} Closing</p><p className="mt-1 font-bold text-white">{formatMoney(closing(mode))}</p></div>)}</div></Card>
    <Card className="p-5"><h2 className="mb-3 font-bold text-white">Opening cash</h2><form className="flex flex-wrap items-end gap-3" onSubmit={saveOpening}><Field label="Opening cash (₹)" type="number" min="0" step="0.01" required value={openingAmount} onChange={(e) => setOpeningAmount(e.target.value)} /><Button type="submit">Record opening cash</Button></form></Card>
    <Card className="p-5"><h2 className="mb-3 font-bold text-white">Owner cash adjustment</h2><form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={save}><Field as="select" label="Direction" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}><option value="in">Owner Cash In</option><option value="out">Owner Cash Out</option></Field><Field label="Amount (₹)" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /><Field as="select" label="Mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>{METHODS.map((mode) => <option key={mode}>{mode}</option>)}</Field><Field label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /><Button type="submit">Record adjustment</Button></form></Card>
  </div>;
}

function Quotations({ storeId, inventory, quotations, general = {}, showToast }) {
  const [form, setForm] = useState({ customer: '', phone: '', itemId: '', qty: 1, validUntil: dateInput(), notes: '' });
  const [busyId, setBusyId] = useState('');
  const selected = inventory.find((item) => item.id === form.itemId);
  const rate = toNumber(selected?.sellingPrice ?? selected?.mrp);
  const amount = rate * Number(form.qty || 0);
  const gstPercent = toNumber(selected?.gstPercent);
  const gstAmount = amount * gstPercent / 100;
  const grandTotal = amount + gstAmount;
  const create = async (event) => { event.preventDefault(); if (!selected || Number(form.qty) <= 0) return showToast('Choose an item and quantity.', 'error');
    try { await addDoc(storePath(storeId, 'quotations'), { customerName: form.customer.trim(), customerPhone: form.phone.trim(), items: [{ inventoryId: selected.id, name: selected.name, qty: Number(form.qty), rate, hsn: selected.hsn || '', gstPercent, taxableValue: amount, cgst: gstAmount / 2, sgst: gstAmount / 2 }], totals: { taxableValue: amount, cgst: gstAmount / 2, sgst: gstAmount / 2, gstTotal: gstAmount, grandTotal }, validUntil: form.validUntil, notes: form.notes.trim(), status: 'Draft', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); setForm({ ...form, customer: '', phone: '', qty: 1, notes: '' }); showToast('Quotation saved without changing stock.'); }
    catch { showToast('Quotation could not be saved.', 'error'); }
  };
  const share = async (quote) => { const message = `Estimate for ${quote.customerName || 'Customer'}\n${(quote.items || []).map((item) => `${item.name} × ${item.qty} — ₹${(toNumber(item.rate) * toNumber(item.qty)).toFixed(2)}`).join('\n')}\nTotal: ₹${toNumber(quote.totals?.grandTotal).toFixed(2)}\nValid until: ${quote.validUntil || '—'}`; const phone = String(quote.customerPhone || '').replace(/\D/g, ''); window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer'); if (quote.status === 'Draft') { try { await updateDoc(storeDocument(storeId, 'quotations', quote.id), { status: 'Sent', updatedAt: serverTimestamp() }); } catch { showToast('Quotation shared, but status could not be updated.', 'error'); } } };
  const convert = async (quote) => { if (quote.status === 'Converted' || busyId) return; setBusyId(quote.id);
    try { await runTransaction(db, async (tx) => { const qRef = storeDocument(storeId, 'quotations', quote.id); const qSnap = await tx.get(qRef); if (!qSnap.exists() || qSnap.data().status === 'Converted') throw new Error('This quotation has already been converted.'); const itemRefs = (qSnap.data().items || []).map((item) => storeDocument(storeId, 'inventory', item.inventoryId)); const itemSnaps = await Promise.all(itemRefs.map((ref) => tx.get(ref))); itemSnaps.forEach((snap, index) => { const qty = toNumber(qSnap.data().items[index].qty); if (!snap.exists() || toNumber(snap.data().qty) < qty) throw new Error(`Insufficient stock for ${qSnap.data().items[index].name}.`); }); itemSnaps.forEach((snap, index) => tx.update(itemRefs[index], { qty: increment(-toNumber(qSnap.data().items[index].qty)), updatedAt: serverTimestamp() })); const billRef = doc(storePath(storeId, 'bills')); tx.set(billRef, { buyerDetails: { name: qSnap.data().customerName, phone: qSnap.data().customerPhone }, items: qSnap.data().items, totals: qSnap.data().totals, status: 'finalized', invoiceDetails: { docType: 'tax-invoice', invoiceNumber: `INV-${Date.now()}`, date: dateInput() }, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), convertedFromQuotation: quote.id }); tx.update(qRef, { status: 'Converted', billId: billRef.id, convertedAt: serverTimestamp(), updatedAt: serverTimestamp() }); }); showToast('Quotation converted to bill and stock deducted.'); }
    catch (error) { showToast(error.message || 'Quotation conversion failed.', 'error'); } finally { setBusyId(''); }
  };
  return <div className="space-y-5"><PageHeader title="Quotations & Estimates" subtitle="Prepare an estimate without reserving or deducting stock" />
    <Card className="p-5"><form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={create}><Field label="Customer name" value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} /><Field label="Customer phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /><Field as="select" label="Item" required value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })}><option value="">Select item</option>{inventory.map((item) => <option key={item.id} value={item.id}>{item.name} · {formatMoney(item.sellingPrice ?? item.mrp)}</option>)}</Field><Field label="Quantity" type="number" min="1" step="1" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /><Field label="Valid until" type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} /><Field label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /><p className="self-center text-sm text-slate-300">Estimate: {formatMoney(amount)}</p><Button type="submit"><FileText size={16} /> Save quotation</Button></form></Card>
    <Card className="overflow-hidden p-0"><div className="divide-y divide-white/5">{quotations.map((quote) => <article key={quote.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-semibold text-white">{quote.customerName || 'Walk-in customer'} · {formatMoney(quote.totals?.grandTotal)}</p><p className="mt-1 text-xs text-slate-400">{(quote.items || []).map((item) => `${item.name} × ${item.qty}`).join(', ')} · Valid until {quote.validUntil || '—'}</p><div className="mt-3 flex items-end gap-4">{general.authorizedSignature && <div className="text-xs text-slate-400"><span className="block">Authorized signatory</span><img src={general.authorizedSignature} alt={`${general.storeName || 'Shop'} authorized signatory`} className="mt-1 h-12 max-w-32 bg-white p-1 object-contain" /></div>}{general.upiId && <div className="rounded-lg bg-white p-2"><UpiQrCode store={general} amount={quote.totals?.grandTotal} invoiceNumber={`QUOTE-${String(quote.id).slice(-8)}`} /></div>}</div><span className="mt-2 inline-flex rounded-full border border-white/10 px-2 py-1 text-xs text-slate-300">{quote.status || 'Draft'}</span></div><div className="flex gap-2"><Button variant="secondary" onClick={() => share(quote)}>WhatsApp</Button><Button disabled={quote.status === 'Converted' || busyId === quote.id} onClick={() => convert(quote)}>{quote.status === 'Converted' ? 'Converted' : 'Convert to bill'}</Button></div></article>)}{!quotations.length && <p className="p-6 text-center text-sm text-slate-400">No quotations yet.</p>}</div></Card>
  </div>;
}

function Returns({ storeId, inventory, bills, suppliers, returns, showToast }) {
  const [form, setForm] = useState({ type: 'purchase_return', itemId: '', qty: 1, supplierId: '', reason: 'Damaged', mode: 'Cash', billId: '', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async (event) => {
    event.preventDefault(); if (busy) return; const item = inventory.find((row) => row.id === form.itemId); const qty = Number(form.qty);
    if (!item || !Number.isInteger(qty) || qty < 1) return showToast('Choose an item and whole-number quantity.', 'error');
    setBusy(true);
    try {
      await runTransaction(db, async (tx) => {
        const itemRef = storeDocument(storeId, 'inventory', item.id); const itemSnap = await tx.get(itemRef); if (!itemSnap.exists()) throw new Error('The inventory item no longer exists.');
        const available = toNumber(itemSnap.data().qty); if (form.type === 'purchase_return' && available < qty) throw new Error('Purchase return quantity exceeds available stock.');
        let billSnap;
        let billLine;
        let customerId = '';
        if (form.type === 'sales_return') {
          if (!form.billId) throw new Error('Select the original bill.');
          billSnap = await tx.get(storeDocument(storeId, 'bills', form.billId));
          if (!billSnap.exists()) throw new Error('Original bill not found.');
          const bill = billSnap.data();
          billLine = (bill.items || []).find((row) => row.inventoryId === item.id || row.id === item.id || row.productId === item.id);
          if (!billLine) throw new Error('This item is not on the selected bill.');
          const priorReturns = await tx.get(query(storePath(storeId, 'returns'), where('billId', '==', form.billId)));
          const alreadyReturned = priorReturns.docs.filter((row) => row.data().itemId === item.id).reduce((sum, row) => sum + toNumber(row.data().qty), 0);
          if (qty > toNumber(billLine.qty) - alreadyReturned) throw new Error('Return quantity exceeds the remaining billed quantity.');
          customerId = bill.buyerDetails?.customerId || bill.customerId || '';
        }
        const returnRef = doc(storePath(storeId, 'returns'));
        const amount = toNumber(billLine?.rate ?? billLine?.price ?? item.sellingPrice ?? item.mrp ?? item.rate) * qty;
        tx.set(returnRef, { type: form.type, itemId: item.id, itemName: item.name, qty, amount, supplierId: form.supplierId || '', supplierName: suppliers.find((s) => s.id === form.supplierId)?.name || '', customerId, billId: form.billId || '', reason: form.reason, refundMode: form.mode, note: form.note.trim(), date: dateInput(), createdAt: serverTimestamp() });
        tx.update(itemRef, { qty: increment(form.type === 'purchase_return' ? -qty : qty), updatedAt: serverTimestamp() });
        if (form.type === 'sales_return' && ['Cash Refund', 'UPI Refund'].includes(form.mode)) tx.set(doc(storePath(storeId, 'cashbook')), { type: 'cash_refund', direction: 'out', amount, mode: form.mode.startsWith('UPI') ? 'UPI' : 'Cash', returnId: returnRef.id, date: dateInput(), createdAt: serverTimestamp() });
        if (form.type === 'sales_return' && form.mode === 'Adjust in Customer Khata' && customerId) tx.set(doc(storePath(storeId, 'transactions')), { customerId, customerName: billSnap.data().buyerDetails?.name || '', type: 'CREDIT', amount, paymentMode: 'Khata Adjustment', description: `Sales return · ${item.name}`, returnId: returnRef.id, timestamp: serverTimestamp(), date: dateInput() });
        if (form.type === 'purchase_return' && form.supplierId) tx.set(doc(storePath(storeId, 'supplier_transactions')), { supplierId: form.supplierId, type: 'DEBIT', amount, direction: 'debit', note: `Purchase return · ${item.name}`, returnId: returnRef.id, date: dateInput(), timestamp: serverTimestamp(), createdAt: serverTimestamp() });
      }); showToast('Return recorded and inventory updated.'); setForm({ ...form, qty: 1, note: '' });
    } catch (error) { showToast(error.message || 'Return could not be recorded.', 'error'); } finally { setBusy(false); }
  };
  return <div className="space-y-5"><PageHeader title="Sales & Purchase Returns" subtitle="Create return notes and update store stock" /><Card className="p-5"><form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Field as="select" label="Return type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="purchase_return">Purchase return · Debit note</option><option value="sales_return">Sales return · Credit note</option></Field><Field as="select" label="Item" value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })}><option value="">Select item</option>{inventory.map((item) => <option key={item.id} value={item.id}>{item.name} · stock {item.qty || 0}</option>)}</Field><Field label="Quantity" type="number" min="1" step="1" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />{form.type === 'purchase_return' ? <Field as="select" label="Supplier" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">Select supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</Field> : <><Field as="select" label="Original bill" value={form.billId} onChange={(e) => setForm({ ...form, billId: e.target.value })}><option value="">Select bill</option>{bills.map((bill) => <option key={bill.id} value={bill.id}>{bill.invoiceDetails?.invoiceNumber || bill.id} · {bill.buyerDetails?.name || 'Cash customer'}</option>)}</Field><Field as="select" label="Refund mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}><option>Cash Refund</option><option>UPI Refund</option><option>Adjust in Customer Khata</option></Field></>}<Field as="select" label="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>{['Expired', 'Damaged', 'Excess', 'Other'].map((reason) => <option key={reason}>{reason}</option>)}</Field><Field label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save return note'}</Button></form></Card><Card className="overflow-hidden p-0"><div className="divide-y divide-white/5">{returns.map((row) => <div key={row.id} className="flex flex-wrap justify-between gap-3 p-4"><div><p className="font-semibold text-white">{row.type === 'sales_return' ? 'Credit note' : 'Debit note'} · {row.itemName} × {row.qty}</p><p className="text-xs text-slate-400">{row.date} · {row.reason} · {formatMoney(row.amount)}</p></div><button type="button" className="text-sm text-brand-sky underline" onClick={() => window.print()}>Print note</button></div>)}{!returns.length && <p className="p-6 text-center text-sm text-slate-400">No returns recorded.</p>}</div></Card></div>;
}

export default function ProOperations({ user, data = {}, settings = {}, showToast = () => {}, initialSection = 'expenses', navigate }) {
  const storeId = user?.storeId;
  const role = user?.role || 'worker';
  const section = initialSection;
  const goTo = (id) => navigate?.(id);
  useEffect(() => {
    if (role === 'worker' && section !== 'quotations') navigate?.('quotations');
  }, [role, section, navigate]);
  const links = role === 'worker' ? ['quotations'] : role === 'accountant' ? ['expenses', 'cashbook'] : ['expenses', 'cashbook', 'returns', 'quotations'];
  if (!storeId) return <Card className="p-5">Select a store to manage its records.</Card>;
  const view = section === 'quotations' ? <Quotations storeId={storeId} inventory={data.inventory || []} quotations={data.quotations || []} general={settings.general || {}} showToast={showToast} /> : section === 'returns' ? <Returns storeId={storeId} inventory={data.inventory || []} bills={data.bills || []} suppliers={data.suppliers || []} returns={data.returns || []} showToast={showToast} /> : section === 'cashbook' ? <Cashbook storeId={storeId} storeName={settings.general?.storeName || user?.name} reportData={data} expenses={data.expenses || []} cashbook={data.cashbook || []} bills={data.bills || []} supplierTransactions={data.supplierTransactions || []} customerTransactions={data.customerTransactions || []} showToast={showToast} /> : <ExpenseBook storeId={storeId} expenses={data.expenses || []} showToast={showToast} />;
  return <div className="space-y-4"><div className="flex flex-wrap gap-2" aria-label="Operations sections">{links.map((id) => <button key={id} type="button" onClick={() => goTo(id)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${section === id ? 'border-brand-sky/40 bg-brand-sky/10 text-brand-sky' : 'border-white/10 text-slate-300'}`}>{({ expenses: 'Expenses', cashbook: 'Daily Cashbook', returns: 'Returns', quotations: 'Quotations' })[id]}</button>)}</div>{view}</div>;
}
