import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { Button, Card, Field, BrandMark } from '../ui';
import { formatMoney } from '../../lib/format';

export default function OnlineStore({ storeId }) {
  const [catalog, setCatalog] = useState(null);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({});
  const [form, setForm] = useState({ customerName: '', customerPhone: '', address: '', paymentPreference: 'Cash on Delivery' });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; getDoc(doc(db, 'public_catalogs', storeId)).then((snapshot) => { if (alive) setCatalog(snapshot.exists() ? snapshot.data() : null); }).catch(() => { if (alive) setCatalog(null); }); return () => { alive = false; }; }, [storeId]);
  const products = useMemo(() => (catalog?.products || []).filter((item) => item.inStock && `${item.name} ${item.category}`.toLowerCase().includes(search.toLowerCase())), [catalog, search]);
  const cartLines = products.filter((item) => cart[item.id] > 0).map((item) => ({ inventoryId: item.id, name: item.name, category: item.category || '', price: Number(item.price), qty: Number(cart[item.id]), unit: item.unit || 'unit' }));
  const subtotal = cartLines.reduce((sum, item) => sum + item.price * item.qty, 0);
  const fee = Number(catalog?.deliveryFee || 0);
  const total = subtotal + fee;
  const placeOrder = async (event) => {
    event.preventDefault();
    if (!cartLines.length || subtotal < Number(catalog?.minOrderAmount || 0)) return;
    setBusy(true);
    try {
      await addDoc(collection(db, 'stores', storeId, 'online_orders'), { customerName: form.customerName.trim(), customerPhone: form.customerPhone.replace(/\D/g, ''), address: form.address.trim(), paymentPreference: form.paymentPreference, items: cartLines, subtotal, deliveryFee: fee, total, status: 'New', createdAt: new Date().toISOString() });
      setCart({}); setForm({ customerName: '', customerPhone: '', address: '', paymentPreference: 'Cash on Delivery' }); setNotice('Your order has been placed. The store will contact you shortly.');
    } catch { setNotice('We could not place your order. Please contact the store and try again.'); }
    finally { setBusy(false); }
  };
  if (!catalog?.enabled) return <main className="min-h-screen bg-ink-950 p-6 text-white"><Card className="mx-auto mt-16 max-w-lg text-center"><h1 className="text-xl font-bold">Store unavailable</h1><p className="mt-2 text-slate-400">This online store is not accepting orders right now.</p></Card></main>;
  return <main className="min-h-screen overflow-x-hidden bg-ink-950 text-white"><header className="border-b border-white/10"><div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4"><BrandMark /><span className="text-sm text-slate-300">{catalog.storeName || 'Online Store'}</span></div></header><div className="mx-auto grid max-w-5xl gap-5 px-4 py-6 lg:grid-cols-[1.4fr_0.8fr]"><section><h1 className="text-2xl font-bold">Shop products</h1><p className="mt-1 text-sm text-slate-400">Order for home delivery from {catalog.storeName || 'your local store'}.</p><Field className="mt-4" label="Search products" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by product or category" /><div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">{products.map((product) => <Card key={product.id} className="flex min-w-0 items-center justify-between gap-3"><div className="min-w-0"><strong className="block truncate">{product.name}</strong><span className="text-xs text-slate-400">{product.category || 'Product'} · {product.unit || 'unit'}</span><p className="mt-1 font-semibold">{formatMoney(product.price)}</p></div><div className="flex items-center gap-2"><Button variant="secondary" aria-label={`Remove one ${product.name}`} onClick={() => setCart((old) => ({ ...old, [product.id]: Math.max(0, (old[product.id] || 0) - 1) }))}>−</Button><span className="w-5 text-center">{cart[product.id] || 0}</span><Button aria-label={`Add one ${product.name}`} onClick={() => setCart((old) => ({ ...old, [product.id]: (old[product.id] || 0) + 1 }))}>+</Button></div></Card>)}</div>{!products.length && <Card className="mt-4 text-sm text-slate-400">No products match that search.</Card>}</section><aside><Card className="space-y-3"><h2 className="text-lg font-bold">Your order</h2>{cartLines.map((line) => <div key={line.inventoryId} className="flex justify-between gap-3 text-sm"><span className="truncate">{line.name} × {line.qty}</span><span>{formatMoney(line.price * line.qty)}</span></div>)}<div className="border-t border-white/10 pt-3 text-sm text-slate-300"><div className="flex justify-between"><span>Delivery</span><span>{formatMoney(fee)}</span></div><div className="mt-1 flex justify-between font-bold text-white"><span>Total</span><span>{formatMoney(total)}</span></div></div>{subtotal < Number(catalog.minOrderAmount || 0) && <p className="text-xs text-amber-300">Minimum order: {formatMoney(catalog.minOrderAmount)}</p>}<form className="space-y-3" onSubmit={placeOrder}><Field label="Your name" value={form.customerName} onChange={(event) => setForm({ ...form, customerName: event.target.value })} required maxLength={100} /><Field label="Mobile number" type="tel" inputMode="tel" value={form.customerPhone} onChange={(event) => setForm({ ...form, customerPhone: event.target.value })} required minLength={10} maxLength={15} /><Field as="textarea" label="Delivery address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} required maxLength={500} /><Field as="select" label="Payment preference" value={form.paymentPreference} onChange={(event) => setForm({ ...form, paymentPreference: event.target.value })}><option>Cash on Delivery</option><option>Pay via UPI</option></Field><Button type="submit" className="w-full" disabled={busy || !cartLines.length || subtotal < Number(catalog.minOrderAmount || 0)}>{busy ? 'Placing order…' : 'Place order'}</Button></form>{notice && <p role="status" className="text-sm text-brand-green">{notice}</p>}</Card></aside></div></main>;
}
