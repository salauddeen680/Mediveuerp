import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowUpRight, Check, CircleDollarSign, ClipboardCheck, PackageCheck, Truck, Users, Wallet } from 'lucide-react';
import { db } from '../firebase';
import { storeCollection, storeDocument } from '../lib/storeAccess';
import { buildOnlineBill, calculateSalary } from '../lib/phase3';
import { formatMoney } from '../lib/format';
import { Button, Card, Field, PageHeader, Badge } from './ui';

const dayKey = () => new Date().toISOString().slice(0, 10);
const monthKey = () => dayKey().slice(0, 7);
const rows = (snapshot) => snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
const DELIVERY_STATES = ['Pending', 'Packed', 'Out for Delivery', 'Delivered', 'Failed'];
const ORDER_STATES = ['New', 'Accepted', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'];

function shareStatus(delivery) {
  const phone = String(delivery.customerPhone || '').replace(/\D/g, '');
  if (!phone) return;
  const text = `Delivery update: your order is ${delivery.status}.`;
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

function Orders({ storeId, orders, user, showToast, refresh }) {
  const convert = async (order) => {
    try {
      await runTransaction(db, async (tx) => {
        const orderRef = storeDocument(storeId, 'online_orders', order.id);
        const latest = await tx.get(orderRef);
        if (!latest.exists() || latest.data().convertedToBillId) throw new Error('This order has already been converted.');
        const orderData = { id: latest.id, ...latest.data() };
        if (!['New', 'Accepted'].includes(orderData.status)) throw new Error('Only new or accepted orders can be converted.');
        const itemIds = [...new Set((orderData.items || []).map((item) => String(item.inventoryId || '')).filter(Boolean))];
        const itemRefs = itemIds.map((id) => storeDocument(storeId, 'inventory', id));
        const catalogRef = doc(db, 'public_catalogs', storeId);
        const [itemSnaps, catalogSnap] = await Promise.all([Promise.all(itemRefs.map((ref) => tx.get(ref))), tx.get(catalogRef)]);
        if (!catalogSnap.exists()) throw new Error('The public product catalog could not be verified.');
        const stock = new Map(itemSnaps.map((snap) => [snap.id, snap]));
        const listedProducts = new Map((catalogSnap.data().products || []).map((item) => [String(item.id), item]));
        const requestedQty = new Map();
        for (const item of orderData.items || []) {
          const qty = Number(item.qty);
          if (!item.inventoryId || !Number.isInteger(qty) || qty <= 0 || qty > 1000) throw new Error('An order line is invalid.');
          requestedQty.set(item.inventoryId, (requestedQty.get(item.inventoryId) || 0) + qty);
          const listed = listedProducts.get(item.inventoryId);
          if (!listed?.inStock) throw new Error(`${item.name || 'A product'} is no longer listed for online ordering.`);
        }
        for (const [id, qty] of requestedQty) {
          const snap = stock.get(id);
          if (!snap?.exists() || Number(snap.data().qty ?? snap.data().stock ?? 0) < qty) throw new Error(`Insufficient stock for ${snap?.data()?.name || id}.`);
        }
        let subtotal = 0;
        const verifiedItems = (orderData.items || []).map((item) => {
          const snap = stock.get(item.inventoryId);
          const product = snap.data();
          const rate = Number(product.sellingPrice ?? product.price ?? 0);
          const qty = Number(item.qty);
          if (!Number.isFinite(rate) || rate < 0) throw new Error('An order line is invalid.');
          subtotal += rate * qty;
          return { inventoryId: snap.id, name: String(product.name || item.name || 'Product'), qty, rate, price: rate, unit: String(product.unit || 'unit') };
        });
        const deliveryFee = Math.max(0, Number(catalogSnap.data()?.deliveryFee || 0));
        orderData.items = verifiedItems;
        orderData.deliveryFee = deliveryFee;
        orderData.total = subtotal + deliveryFee;
        const billRef = doc(storeCollection(storeId, 'bills'));
        const deliveryRef = doc(storeCollection(storeId, 'deliveries'));
        const bill = buildOnlineBill(orderData, storeId, billRef.id, user?.uid);
        bill.totals = { ...bill.totals, grandTotal: orderData.total, balanceDue: orderData.total };
        tx.set(billRef, bill);
        for (const [inventoryId, qty] of requestedQty) {
          const ref = storeDocument(storeId, 'inventory', inventoryId);
          const snap = stock.get(inventoryId);
          tx.update(ref, { qty: Number(snap.data().qty ?? snap.data().stock ?? 0) - qty, phase3OrderId: order.id, phase3BillId: billRef.id, updatedAt: serverTimestamp() });
        }
        tx.set(deliveryRef, { source: 'online_order', orderId: order.id, billId: billRef.id, customerName: orderData.customerName, customerPhone: orderData.customerPhone, address: orderData.address, amount: orderData.total, paymentMode: orderData.paymentPreference === 'Pay via UPI' ? 'UPI' : 'Cash', status: 'Pending', createdAt: serverTimestamp() });
        tx.update(orderRef, { status: 'Converted', items: verifiedItems, inventoryIds: bill.inventoryIds, total: orderData.total, convertedToBillId: billRef.id, deliveryId: deliveryRef.id, convertedAt: serverTimestamp() });
      });
      refresh();
      showToast('Order converted to GST bill and delivery created.');
    } catch (error) { showToast(error.message || 'Order conversion failed.', 'error'); }
  };
  const status = async (order, value) => { try { await updateDoc(storeDocument(storeId, 'online_orders', order.id), { status: value, updatedAt: serverTimestamp() }); refresh(); } catch { showToast('Order status could not be updated.', 'error'); } };
  return <section className="space-y-4"><PageHeader title="Online orders" subtitle="Review storefront orders and convert accepted orders to GST bills." />{orders.map((order) => <Card key={order.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="text-white">{order.customerName}</strong><Badge>{order.status}</Badge></div><p className="mt-1 text-sm text-slate-400">{order.customerPhone} · {order.address}</p><p className="mt-1 text-xs text-slate-400">{(order.items || []).map((item) => `${item.name} × ${item.qty}`).join(', ')} · {formatMoney(order.total)}</p></div><div className="flex flex-wrap gap-2"><select aria-label={`Status for ${order.customerName}`} className="field max-w-48" value={order.status} onChange={(event) => status(order, event.target.value)}>{ORDER_STATES.map((state) => <option key={state}>{state}</option>)}</select>{!order.convertedToBillId && <Button onClick={() => convert(order)} disabled={!['New', 'Accepted'].includes(order.status)}><ArrowUpRight size={16} /> Convert to GST bill</Button>}</div></Card>)}{!orders.length && <Card className="text-sm text-slate-400">No online orders yet.</Card>}</section>;
}

function Deliveries({ storeId, deliveries, bills, staff, showToast, refresh }) {
  const [billId, setBillId] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [staffId, setStaffId] = useState('');
  const [codId, setCodId] = useState('');
  const available = bills.filter((bill) => bill.status === 'final' && !deliveries.some((delivery) => delivery.billId === bill.id));
  const create = async (event) => {
    event.preventDefault();
    const bill = bills.find((entry) => entry.id === billId);
    if (!bill || !address.trim()) return;
    try { await addDoc(storeCollection(storeId, 'deliveries'), { source: 'bill', billId, customerName: bill.buyerDetails?.name || 'Customer', customerPhone: phone.trim() || bill.buyerDetails?.phone || '', address: address.trim(), amount: Number(bill.totals?.grandTotal || bill.total || 0), status: 'Pending', createdAt: serverTimestamp() }); setBillId(''); setAddress(''); setPhone(''); refresh(); showToast('Delivery created.'); }
    catch { showToast('Delivery could not be created.', 'error'); }
  };
  const update = async (delivery, patch) => { try { await updateDoc(storeDocument(storeId, 'deliveries', delivery.id), { ...patch, updatedAt: serverTimestamp() }); refresh(); } catch { showToast('Delivery could not be updated.', 'error'); } };
  const collect = async (delivery) => {
    try {
      const cashbook = doc(storeCollection(storeId, 'cashbook'), `delivery-${delivery.id}`);
      await runTransaction(db, async (tx) => {
        const ref = storeDocument(storeId, 'deliveries', delivery.id);
        const snapshot = await tx.get(ref);
        if (!snapshot.exists() || snapshot.data().codCollected) return;
        tx.update(ref, { codCollected: true, codCollectedAt: serverTimestamp() });
        tx.set(cashbook, { type: 'delivery_cod', direction: 'in', amount: Number(delivery.amount || 0), mode: delivery.paymentMode || 'Cash', note: `COD collected · ${delivery.customerName}`, deliveryId: delivery.id, date: dayKey(), createdAt: serverTimestamp() });
      }); refresh(); showToast('COD collection recorded in cashbook.');
    } catch { showToast('COD collection could not be recorded.', 'error'); }
  };
  return <section className="space-y-4"><PageHeader title="Deliveries" subtitle="Track local delivery jobs and record cash-on-delivery collections." /><Card><form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={create}><Field as="select" label="Final bill" value={billId} onChange={(event) => setBillId(event.target.value)} required><option value="">Select bill</option>{available.map((bill) => <option key={bill.id} value={bill.id}>{bill.invoiceDetails?.invoiceNumber || bill.id} · {bill.buyerDetails?.name || 'Customer'}</option>)}</Field><Field label="Delivery address" value={address} onChange={(event) => setAddress(event.target.value)} required /><Field label="Customer phone" value={phone} onChange={(event) => setPhone(event.target.value)} /><Button type="submit" disabled={!billId}>Create delivery</Button></form></Card>{deliveries.map((delivery) => <Card key={delivery.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><strong className="text-white">{delivery.customerName}</strong><Badge>{delivery.status}</Badge></div><p className="text-sm text-slate-400">{delivery.customerPhone} · {delivery.address}</p><p className="text-xs text-slate-500">{formatMoney(delivery.amount)}{delivery.codCollected ? ' · COD collected' : ''}</p></div><div className="flex flex-wrap gap-2"><select aria-label={`Delivery person for ${delivery.customerName}`} className="field max-w-44" value={delivery.assignedTo || ''} onChange={(event) => update(delivery, { assignedTo: event.target.value })}><option value="">Assign staff</option>{staff.map((member) => <option key={member.id} value={member.id}>{member.name || member.displayName || member.email}</option>)}</select><select aria-label={`Delivery status for ${delivery.customerName}`} className="field max-w-44" value={delivery.status} onChange={(event) => update(delivery, { status: event.target.value })}>{DELIVERY_STATES.map((state) => <option key={state}>{state}</option>)}</select>{delivery.status === 'Delivered' && !delivery.codCollected && <Button variant="secondary" onClick={() => collect(delivery)}>Record COD</Button>}<Button variant="secondary" onClick={() => shareStatus(delivery)}>WhatsApp</Button></div></Card>)}{!deliveries.length && <Card className="text-sm text-slate-400">No deliveries to show.</Card>}</section>;
}

function Attendance({ storeId, staff, attendance, showToast, refresh }) {
  const [date, setDate] = useState(dayKey());
  const members = staff.filter((member) => member.status === 'active');
  const save = async (member, status) => {
    try { await setDoc(storeDocument(storeId, 'attendance', `${date}_${member.id}`), { date, staffId: member.id, staffName: member.name || member.displayName || member.email, status, updatedAt: serverTimestamp() }, { merge: true }); refresh(); showToast(`${status} marked for ${member.name || member.email}.`); }
    catch { showToast('Attendance could not be saved.', 'error'); }
  };
  const monthRows = attendance.filter((entry) => String(entry.date || '').startsWith(date.slice(0, 7)));
  const monthDays = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
  const dayTone = { Present: 'bg-brand-green/30 text-brand-green', 'Half-Day': 'bg-amber-400/25 text-amber-200', Absent: 'bg-red-400/20 text-red-200', 'Paid Leave': 'bg-brand-sky/25 text-brand-sky' };
  return <section className="space-y-4"><PageHeader title="Attendance register" subtitle="Tap once to record each staff member’s daily attendance." /><Card className="space-y-4"><Field label="Attendance date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /><div className="divide-y divide-white/10">{members.map((member) => { const current = attendance.find((entry) => entry.date === date && entry.staffId === member.id)?.status; return <div key={member.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><strong className="text-white">{member.name || member.displayName || member.email}</strong><p className="text-xs text-slate-400">Monthly attendance summary</p><div className="mt-2 grid w-full max-w-xl grid-cols-7 gap-1 sm:grid-cols-10" aria-label={`${date.slice(0, 7)} attendance grid for ${member.name || member.email}`}>{Array.from({ length: monthDays }, (_, index) => { const day = index + 1; const key = `${date.slice(0, 7)}-${String(day).padStart(2, '0')}`; const status = monthRows.find((entry) => entry.staffId === member.id && entry.date === key)?.status; return <span key={day} title={status ? `Day ${day}: ${status}` : `Day ${day}: not marked`} className={`grid size-7 place-items-center rounded text-[10px] ${status ? dayTone[status] || 'bg-white/10 text-slate-300' : 'bg-white/5 text-slate-500'}`}>{day}</span>; })}</div></div><div className="flex flex-wrap gap-2">{['Present', 'Half-Day', 'Absent', 'Paid Leave'].map((status) => <Button key={status} variant={current === status ? 'primary' : 'secondary'} className="px-3" onClick={() => save(member, status)}>{current === status && <Check size={14} />}{status}</Button>)}</div></div>; })}{!members.length && <p className="py-4 text-sm text-slate-400">No active staff members found.</p>}</div></Card></section>;
}

function Payroll({ storeId, staff, attendance, payroll, showToast, refresh }) {
  const [month, setMonth] = useState(monthKey());
  const [selectedStaff, setSelectedStaff] = useState('');
  const [baseSalary, setBaseSalary] = useState('');
  const [adjustments, setAdjustments] = useState({ advances: '0', deductions: '0', bonus: '0', overtime: '0' });
  const [mode, setMode] = useState('Cash');
  const activeStaff = staff.filter((member) => member.status === 'active' && member.role !== 'owner');
  const current = activeStaff.find((member) => member.id === selectedStaff);
  const records = attendance.filter((entry) => entry.staffId === selectedStaff && String(entry.date || '').startsWith(month));
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const savedBaseSalary = payroll.find((entry) => entry.id === `${selectedStaff}_settings`)?.monthlyBaseSalary;
  const salary = calculateSalary({ baseSalary: Number(baseSalary || savedBaseSalary || current?.monthlyBaseSalary || 0), attendance: records, monthDays: days, ...Object.fromEntries(Object.entries(adjustments).map(([key, value]) => [key, Number(value || 0)])) });
  const paid = payroll.some((entry) => entry.id === `${selectedStaff}_${month}` && entry.status === 'Paid');
  const configure = async () => { if (!current) return; try { await setDoc(storeDocument(storeId, 'payroll', `${current.id}_settings`), { staffId: current.id, monthlyBaseSalary: Math.max(0, Number(baseSalary) || 0), updatedAt: serverTimestamp() }, { merge: true }); refresh(); showToast('Monthly base salary saved.'); } catch { showToast('Salary could not be saved.', 'error'); } };
  const pay = async () => {
    if (!current || paid || salary.net <= 0) return;
    const id = `${current.id}_${month}`;
    try { await runTransaction(db, async (tx) => { const payrollRef = storeDocument(storeId, 'payroll', id); const snap = await tx.get(payrollRef); if (snap.exists() && snap.data().status === 'Paid') throw new Error('Salary already marked paid.'); const expenseRef = storeDocument(storeId, 'expenses', `salary-${id}`); const cashRef = storeDocument(storeId, 'cashbook', `salary-${id}`); const slip = { staffId: current.id, staffName: current.name || current.displayName || current.email, month, ...salary, ...Object.fromEntries(Object.entries(adjustments).map(([key, value]) => [key, Number(value || 0)])), mode, status: 'Paid', paidAt: serverTimestamp() }; tx.set(payrollRef, slip); tx.set(expenseRef, { type: 'Staff Salary', amount: salary.net, date: dayKey(), staffId: current.id, month, mode, note: `Salary paid to ${slip.staffName} · ${month}`, createdAt: serverTimestamp() }); tx.set(cashRef, { type: 'staff_salary', direction: 'out', amount: salary.net, mode, date: dayKey(), note: `Salary · ${slip.staffName} · ${month}`, createdAt: serverTimestamp() }); }); refresh(); showToast('Salary paid and recorded in expenses and cashbook.'); }
    catch (error) { showToast(error.message || 'Salary payment could not be recorded.', 'error'); }
  };
  const share = () => { if (!current) return; const text = `Salary slip · ${month}\n${current.name || current.displayName || current.email}\nPayable days: ${salary.payableDays}\nNet payable: ${formatMoney(salary.net)}`; window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer'); };
  return <section className="space-y-4"><PageHeader title="Payroll" subtitle="Configure monthly salary, calculate attendance-based pay and issue a shareable slip." /><Card className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Field as="select" label="Staff member" value={selectedStaff} onChange={(event) => { setSelectedStaff(event.target.value); const member = activeStaff.find((entry) => entry.id === event.target.value); const saved = payroll.find((entry) => entry.id === `${event.target.value}_settings`); setBaseSalary(String(saved?.monthlyBaseSalary ?? member?.monthlyBaseSalary ?? '')); }}><option value="">Select staff</option>{activeStaff.map((member) => <option key={member.id} value={member.id}>{member.name || member.displayName || member.email}</option>)}</Field><Field label="Payroll month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /><Field label="Monthly base salary" type="number" min="0" value={baseSalary} onChange={(event) => setBaseSalary(event.target.value)} /><Button onClick={configure} disabled={!current}>Save base salary</Button>{Object.entries(adjustments).map(([key, value]) => <Field key={key} label={key[0].toUpperCase() + key.slice(1)} type="number" min="0" value={value} onChange={(event) => setAdjustments((old) => ({ ...old, [key]: event.target.value }))} />)}</Card><Card className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm text-slate-400">Attendance payable days</p><p className="text-2xl font-bold text-white">{salary.payableDays} / {days}</p></div><div><p className="text-sm text-slate-400">Net payable</p><p className="text-2xl font-bold text-white">{formatMoney(salary.net)}</p></div></div><Field as="select" label="Payment mode" value={mode} onChange={(event) => setMode(event.target.value)}><option>Cash</option><option>UPI</option><option>Bank</option></Field><div className="flex flex-wrap gap-2"><Button onClick={pay} disabled={!current || paid || salary.net <= 0}>{paid ? 'Salary paid' : 'Mark salary paid'}</Button><Button variant="secondary" onClick={share} disabled={!current}>Share salary slip</Button><Button variant="secondary" onClick={() => window.print()} disabled={!current}>Print slip</Button></div></Card></section>;
}

function Reminders({ storeId, reminders, customers, showToast, refresh }) {
  const [form, setForm] = useState({ customerId: '', date: dayKey(), message: '' });
  const create = async (event) => { event.preventDefault(); const customer = customers.find((entry) => entry.id === form.customerId); if (!customer) return; try { await addDoc(storeCollection(storeId, 'crm_reminders'), { customerId: customer.id, customerName: customer.name, customerPhone: customer.phone || customer.mobile || '', date: form.date, message: form.message.trim() || `Hello ${customer.name}, it may be time for your refill.`, status: 'open', createdAt: serverTimestamp() }); refresh(); showToast('Customer reminder scheduled.'); setForm({ customerId: '', date: dayKey(), message: '' }); } catch { showToast('Reminder could not be saved.', 'error'); } };
  const share = (entry) => { const phone = String(entry.customerPhone || '').replace(/\D/g, ''); const url = `https://wa.me/${phone}?text=${encodeURIComponent(entry.message)}`; window.open(url, '_blank', 'noopener,noreferrer'); };
  const close = async (entry) => { try { await updateDoc(storeDocument(storeId, 'crm_reminders', entry.id), { status: 'done', completedAt: serverTimestamp() }); refresh(); } catch { showToast('Reminder could not be completed.', 'error'); } };
  const due = reminders.filter((entry) => entry.status !== 'done').sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return <section className="space-y-4"><PageHeader title="Customer reminders" subtitle="Plan refill follow-ups and share personalized WhatsApp messages." /><Card><form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Field as="select" label="Customer" value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })} required><option value="">Select customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</Field><Field label="Reminder date" type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required /><Field label="Message (optional)" value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} /><Button type="submit">Schedule reminder</Button></form></Card>{due.map((entry) => <Card key={entry.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><strong className="text-white">{entry.customerName}</strong><p className="flex flex-wrap items-center gap-2 text-sm text-slate-400"><Badge tone={entry.date === dayKey() ? 'warning' : entry.date < dayKey() ? 'danger' : 'info'}>{entry.date === dayKey() ? 'Due today' : entry.date < dayKey() ? 'Overdue' : 'Upcoming'}</Badge>{entry.date} · {entry.message}</p></div><div className="flex gap-2"><Button variant="secondary" onClick={() => share(entry)}>WhatsApp</Button><Button variant="secondary" onClick={() => close(entry)}>Complete</Button></div></Card>)}{!due.length && <Card className="text-sm text-slate-400">No upcoming reminders.</Card>}</section>;
}

export default function PhaseThree({ section, activeStoreId, role, user, inventory = [], bills = [], customers = [], showToast = () => {} }) {
  const [staff, setStaff] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [payroll, setPayroll] = useState([]);
  const [orders, setOrders] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!activeStoreId || !['owner', 'manager', 'accountant'].includes(role)) { setStaff([]); setAttendance([]); setPayroll([]); setOrders([]); setDeliveries([]); setReminders([]); return undefined; }
    let cancelled = false;
    [
      ['members', setStaff], ['attendance', setAttendance], ['payroll', setPayroll], ['online_orders', setOrders], ['deliveries', setDeliveries], ['crm_reminders', setReminders],
    ].forEach(([name, setter]) => {
      getDocs(storeCollection(activeStoreId, name))
        .then((snapshot) => { if (!cancelled) setter(rows(snapshot)); })
        .catch((error) => console.warn(`Phase 3 ${name} could not be loaded`, error));
    });
    return () => { cancelled = true; };
  }, [activeStoreId, role, reloadKey]);
  const refresh = () => setReloadKey((key) => key + 1);
  const props = { storeId: activeStoreId, staff, attendance, payroll, orders, deliveries, reminders, inventory, bills, customers, user, showToast, refresh };
  if (!activeStoreId) return <Card>Choose a store to continue.</Card>;
  if (section === 'attendance') return <Attendance {...props} />;
  if (section === 'payroll') return <Payroll {...props} />;
  if (section === 'deliveries') return <Deliveries {...props} />;
  if (section === 'onlineOrders') return <Orders {...props} />;
  if (section === 'crm') return <Reminders {...props} />;
  return <Card>Phase 3 section not found.</Card>;
}
