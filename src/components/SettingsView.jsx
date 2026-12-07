import React, { useRef, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { collection, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { Download, Upload, Save } from 'lucide-react';
import { UpdateActions } from './UpdatePrompt';
import { APP_VERSION, getAndroidUpdateState, subscribeAndroidUpdates } from '../lib/androidUpdates';
import { db } from '../firebase';
import { Button, Card, Field, PageHeader } from './ui';
import { TEMPLATES } from './invoice-templates';
import { storeCollection, storeDocument } from '../lib/storeAccess';
import { readableFirebaseError } from '../lib/firebaseError';
import { persistentStore } from '../lib/sessionStore';
import { CINEMATIC_LOGIN_KEY, isCinematicLoginEnabled } from '../lib/loginSplash';

const GENERAL_FIELDS = [
  ['storeName', 'Store Name', 'sm:col-span-2'],
  ['tagline', 'Tagline (optional)', 'sm:col-span-2'],
  ['address', 'Address', 'sm:col-span-2'],
  ['phone', 'Phone'],
  ['email', 'Email'],
  ['gstin', 'GSTIN'],
  ['dlNumber', 'Drug License No.'],
  ['fssai', 'FSSAI License No.'],
  ['stateName', 'State'],
];

const BANK_FIELDS = [
  ['bankName', 'Bank Name'], ['accountNo', 'Account No.'], ['ifsc', 'IFSC'], ['branch', 'Branch'],
  ['upiId', 'UPI ID (VPA, e.g. shop@upi)'], ['upiPayeeName', 'UPI Payee Name (optional)'],
];

export default function SettingsView({ user, userData, data, showToast, navigate, previewLoginAnimation }) {
  const [cinematicLogin, setCinematicLogin] = useState(() => isCinematicLoginEnabled(persistentStore));
  const s = userData?.settings || {};
  const [general, setGeneral] = useState(() => ({ ...Object.fromEntries(GENERAL_FIELDS.map(([k]) => [k, ''])), ...Object.fromEntries(BANK_FIELDS.map(([k]) => [k, ''])), terms: '', storeType: userData?.storeType || 'pharmacy', storeName: userData?.name || '', ...(s.general || {}) }));
  const [invoice, setInvoice] = useState(() => ({ prefix: 'INV', defaultTemplate: userData?.storeType === 'retail' ? 'classic' : 'pharma', printFormat: 'a4', allowedTemplates: TEMPLATES.map((template) => template.id), ...(s.invoice || {}) }));
  const [onlineStore, setOnlineStore] = useState(() => ({ enabled: false, deliveryFee: 0, minOrderAmount: 0, ...(s.onlineStore || {}) }));
  const [loyalty, setLoyalty] = useState(() => ({ pointsPerHundred: 1, rupeesPerPoint: 1, ...(s.loyalty || {}) }));
  const [printerStatus, setPrinterStatus] = useState('Not paired');
  const installedVersion = useSyncExternalStore(subscribeAndroidUpdates, () => getAndroidUpdateState().currentVersion || APP_VERSION, () => APP_VERSION);
  const signatureCanvas = useRef(null);
  const signatureDrawing = useRef(false);
  const allowedTemplates = Array.isArray(invoice.allowedTemplates) ? invoice.allowedTemplates : TEMPLATES.map((template) => template.id);
  const toggleTemplate = (templateId) => setInvoice((current) => {
    const currentAllowed = Array.isArray(current.allowedTemplates) ? current.allowedTemplates : TEMPLATES.map((template) => template.id);
    const nextAllowed = currentAllowed.includes(templateId)
      ? currentAllowed.filter((id) => id !== templateId)
      : [...currentAllowed, templateId];
    if (!nextAllowed.length) return current;
    return {
      ...current,
      allowedTemplates: nextAllowed,
      defaultTemplate: nextAllowed.includes(current.defaultTemplate) ? current.defaultTemplate : nextAllowed[0],
    };
  });

  const signaturePoint = (event) => {
    const canvas = signatureCanvas.current;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
  };
  const startSignature = (event) => {
    const point = signaturePoint(event);
    const context = signatureCanvas.current?.getContext('2d');
    if (!point || !context) return;
    signatureDrawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    context.beginPath(); context.moveTo(point.x, point.y); context.lineWidth = 3; context.lineCap = 'round'; context.lineJoin = 'round'; context.strokeStyle = '#111827';
  };
  const drawSignature = (event) => {
    if (!signatureDrawing.current) return;
    const point = signaturePoint(event);
    const context = signatureCanvas.current?.getContext('2d');
    if (point && context) { context.lineTo(point.x, point.y); context.stroke(); }
  };
  const finishSignature = () => {
    if (!signatureDrawing.current) return;
    signatureDrawing.current = false;
    setGeneral((current) => ({ ...current, authorizedSignature: signatureCanvas.current?.toDataURL('image/png') || current.authorizedSignature || '' }));
  };
  const setOnline = (key) => (event) => setOnlineStore((current) => ({ ...current, [key]: key === 'enabled' ? event.target.checked : event.target.value }));
  const toggleCatalogItem = async (item, visible) => {
    try { await updateDoc(storeDocument(user.storeId, 'inventory', item.id), { visibleInOnlineStore: visible }); }
    catch { showToast('Product visibility could not be updated.', 'error'); }
  };

  const testPrinter = async () => {
    try {
      const { buildEscPosReceipt, rawBtIntent, printWithWebBluetooth } = await import('../utils/escPosPrinter.js');
      const mode = invoice.printerMode || 'standard';
      if (mode === 'standard') { window.print(); return; }
      const bytes = buildEscPosReceipt({ store: general, invoice: { invoiceNumber: 'TEST-001', date: new Date().toISOString().slice(0, 10) }, items: [{ description: 'Printer test', qty: 1, rate: 1 }], totals: { taxableValue: 1, cgst: 0.06, sgst: 0.06, grandTotal: 1.12 }, width: invoice.printFormat === '80mm' ? 80 : 58 });
      if (mode === 'rawbt') {
        if (Capacitor.getPlatform() !== 'android') throw new Error('RawBT direct printing is available from the Android app.');
        window.location.href = rawBtIntent(bytes);
      } else {
        const device = await printWithWebBluetooth();
        setPrinterStatus(`Paired: ${device.name || 'Bluetooth printer'}`);
        showToast(`Test receipt sent to ${device.name || 'Bluetooth printer'}.`);
      }
    } catch (error) { setPrinterStatus(error.message || 'Printer unavailable'); showToast(error.message || 'Printer test failed.', 'error'); }
  };

  const save = async (e) => {
    e.preventDefault();
    try {
      const batch = writeBatch(db);
      const storeType = general.storeType || 'pharmacy';
      batch.set(doc(db, 'stores', user.storeId), { name: general.storeName.trim(), storeType, businessType: storeType, updatedAt: new Date() }, { merge: true });
      if (userData?.parentStoreId === user.uid && user.role === 'owner') {
        batch.update(doc(db, 'stores', user.uid, 'branches', user.storeId), { name: general.storeName.trim(), storeType });
      }
      batch.set(storeDocument(user.storeId, 'settings', 'general'), { ...general, storeType, businessType: storeType }, { merge: true });
      batch.set(storeDocument(user.storeId, 'settings', 'invoice'), invoice, { merge: true });
      batch.set(storeDocument(user.storeId, 'settings', 'onlineStore'), onlineStore, { merge: true });
      batch.set(storeDocument(user.storeId, 'settings', 'loyalty'), { pointsPerHundred: Math.max(0, Number(loyalty.pointsPerHundred) || 0), rupeesPerPoint: Math.max(0, Number(loyalty.rupeesPerPoint) || 0) }, { merge: true });
      const publicProducts = (data.inventory || []).filter((item) => item.visibleInOnlineStore).map((item) => ({
        id: item.id,
        name: String(item.name || '').slice(0, 120),
        category: String(item.category || item.section || '').slice(0, 80),
        price: Number(item.sellingPrice ?? item.price ?? 0),
        mrp: Number(item.mrp ?? item.sellingPrice ?? item.price ?? 0),
        inStock: Number(item.qty ?? item.stock ?? 0) > 0,
        unit: String(item.unit || 'unit').slice(0, 30),
      }));
      batch.set(doc(db, 'public_catalogs', user.storeId), {
        enabled: onlineStore.enabled === true,
        storeName: String(general.storeName || 'Online Store').slice(0, 120),
        products: publicProducts,
        deliveryFee: Math.max(0, Number(onlineStore.deliveryFee) || 0),
        minOrderAmount: Math.max(0, Number(onlineStore.minOrderAmount) || 0),
        updatedAt: new Date(),
      }, { merge: true });
      await batch.commit();
      showToast('Settings saved');
    } catch (error) {
      showToast(readableFirebaseError(error, 'Settings could not be saved.'), 'error');
    }
  };

  const exportBackup = async () => {
    try {
      const { generateZipBackup } = await import('../utils/backupExporter');
      await generateZipBackup({ settings: s, medicines: data.inventory, bills: data.bills, customers: data.customers, suppliers: data.suppliers, exportDate: new Date().toISOString() }, general.storeName);
      showToast('Backup downloaded');
    } catch (err) {
      console.error(err);
      showToast('Error creating backup', 'error');
    }
  };

  const importBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const input = e.target;
    const reader = new FileReader();
    reader.onload = async (event) => {
      let imported;
      try {
        imported = JSON.parse(event.target.result);
        if (!imported.exportDate) throw new Error('invalid');
        for (const list of [imported.inventory || imported.medicines, imported.bills, imported.customers, imported.suppliers]) {
          if (list !== undefined && !Array.isArray(list)) throw new Error('invalid');
        }
      } catch {
        showToast('Invalid or corrupted backup file', 'error');
        input.value = '';
        return;
      }

      try {
        const batch = writeBatch(db);
        const put = (name, list) => (list || []).forEach(({ id, ...rest }) => batch.set(id ? storeDocument(user.storeId, name, id) : doc(storeCollection(user.storeId, name)), rest, { merge: true }));
        put('inventory', imported.inventory || imported.medicines);
        put('bills', imported.bills);
        put('customers', imported.customers);
        put('suppliers', imported.suppliers);
        if (imported.settings?.general) batch.set(storeDocument(user.storeId, 'settings', 'general'), imported.settings.general, { merge: true });
        await batch.commit();
        showToast('Backup restored');
      } catch (error) {
        showToast(readableFirebaseError(error, 'Backup restore failed. No records were confirmed as restored.'), 'error');
      } finally {
        input.value = '';
      }
    };
    reader.onerror = () => {
      showToast('The backup file could not be read.', 'error');
      input.value = '';
    };
    reader.readAsText(file);
  };

  const g = (k) => (ev) => setGeneral((p) => ({ ...p, [k]: ev.target.value }));

  return (
    <form onSubmit={save} className="mx-auto min-w-0 max-w-4xl space-y-5">
      <PageHeader title="Settings" subtitle="Store profile, invoice defaults and backup" actions={<Button type="submit"><Save size={16} /> Save</Button>} />

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-bold text-white">Cinematic Login Animation</h2><p className="mt-1 text-sm text-slate-400">Play a short vault reveal after signing in. This preference stays on this device.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" role="switch" aria-checked={cinematicLogin} onClick={() => { const enabled = !cinematicLogin; setCinematicLogin(enabled); persistentStore.setItem(CINEMATIC_LOGIN_KEY, enabled ? 'on' : 'off'); }} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold ${cinematicLogin ? 'border-brand-green/40 bg-brand-green/10 text-brand-green' : 'border-white/15 bg-white/5 text-slate-300'}`}><span className={`size-2 rounded-full ${cinematicLogin ? 'bg-brand-green' : 'bg-slate-500'}`} />{cinematicLogin ? 'ON' : 'OFF'}</button>
          <Button type="button" variant="secondary" onClick={previewLoginAnimation}>Preview Login Animation</Button>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-4">Store profile</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field as="select" label="Business type" value={general.storeType || 'pharmacy'} onChange={g('storeType')}><option value="pharmacy">Medical / Pharmacy</option><option value="retail">General retail store</option><option value="kirana">Kirana / Grocery</option><option value="electronics">Electronics</option><option value="garments">Garments</option><option value="hardware">Hardware</option></Field>
          {GENERAL_FIELDS.map(([k, label, cls]) => <Field key={k} label={label} value={general[k]} onChange={g(k)} className={cls} required={k === 'storeName'} />)}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-4">Bank details & terms (shown on invoices)</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          {BANK_FIELDS.map(([k, label]) => <Field key={k} label={label} value={general[k]} onChange={g(k)} />)}
          <Field as="textarea" rows={3} label="Terms & Conditions" value={general.terms} onChange={g('terms')} className="sm:col-span-2" placeholder="1. Goods once sold will not be taken back." />
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-2">Shop signature / stamp</h2>
        <p className="mb-3 text-sm text-slate-400">Draw a signatory mark. It is saved with this store and printed on A4 invoices and quotations.</p>
        {general.authorizedSignature && <img src={general.authorizedSignature} alt="Saved shop signature" className="mb-3 max-h-16 max-w-48 rounded border border-white/10 bg-white p-2" />}
        <canvas ref={signatureCanvas} width="640" height="180" aria-label="Draw shop signature" onPointerDown={startSignature} onPointerMove={drawSignature} onPointerUp={finishSignature} onPointerCancel={finishSignature} className="h-24 w-full max-w-lg touch-none rounded-lg border border-dashed border-white/20 bg-white cursor-crosshair" />
        <Button type="button" variant="secondary" className="mt-3" onClick={() => { const context = signatureCanvas.current?.getContext('2d'); context?.clearRect(0, 0, signatureCanvas.current.width, signatureCanvas.current.height); setGeneral((current) => ({ ...current, authorizedSignature: '' })); }}>Clear signature</Button>
      </Card>

      <Card className="space-y-4 p-5">
        <div><h2 className="font-bold text-white">Online Store</h2><p className="mt-1 text-sm text-slate-400">Publish a safe product catalog and accept public orders without exposing private store records.</p></div>
        <label className="flex items-center gap-3 text-sm font-semibold text-white"><input type="checkbox" checked={onlineStore.enabled === true} onChange={setOnline('enabled')} /> Enable online ordering</label>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Delivery fee (₹)" type="number" min="0" value={onlineStore.deliveryFee} onChange={setOnline('deliveryFee')} /><Field label="Minimum order amount (₹)" type="number" min="0" value={onlineStore.minOrderAmount} onChange={setOnline('minOrderAmount')} /></div>
        <div className="flex flex-col gap-2 sm:flex-row"><Field label="Store link" value={`${window.location.origin}/store/${user.storeId}`} readOnly /><Button type="button" variant="secondary" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${general.storeName || 'Our Store'}: ${window.location.origin}/store/${user.storeId}`)}`, '_blank', 'noopener,noreferrer')}>Share on WhatsApp</Button></div>
        <div className="max-h-64 divide-y divide-white/10 overflow-y-auto rounded-lg border border-white/10">{(data.inventory || []).map((item) => <label key={item.id} className="flex items-center justify-between gap-3 p-3 text-sm"><span className="min-w-0 truncate text-white">{item.name} <span className="text-xs text-slate-400">· {item.sellingPrice ?? item.price ?? 0} · stock {item.qty ?? item.stock ?? 0}</span></span><input type="checkbox" checked={item.visibleInOnlineStore === true} onChange={(event) => toggleCatalogItem(item, event.target.checked)} aria-label={`Show ${item.name} in online store`} /></label>)}{!data.inventory?.length && <p className="p-3 text-sm text-slate-400">Add products to inventory first.</p>}</div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-1">Customer loyalty</h2><p className="mb-4 text-sm text-slate-400">Configure points earned on fully paid invoices and their redemption value.</p>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Points earned per ₹100 spent" type="number" min="0" value={loyalty.pointsPerHundred} onChange={(event) => setLoyalty((current) => ({ ...current, pointsPerHundred: event.target.value }))} /><Field label="Redemption value per point (₹)" type="number" min="0" step="0.01" value={loyalty.rupeesPerPoint} onChange={(event) => setLoyalty((current) => ({ ...current, rupeesPerPoint: event.target.value }))} /></div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-4">Invoice defaults</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Invoice Prefix" value={invoice.prefix} onChange={(e) => setInvoice((p) => ({ ...p, prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9/]/g, '') }))} />
          <Field as="select" label="Default Template" value={invoice.defaultTemplate} onChange={(e) => setInvoice((p) => ({ ...p, defaultTemplate: e.target.value }))}>
            {TEMPLATES.filter((template) => allowedTemplates.includes(template.id)).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.paper})</option>)}
          </Field>
          <Field as="select" label="Print format" value={invoice.printFormat || 'a4'} onChange={(e) => setInvoice((p) => ({ ...p, printFormat: e.target.value }))}>
            <option value="a4">A4 GST Invoice</option><option value="80mm">80mm Thermal Receipt</option><option value="58mm">58mm Compact Thermal Receipt</option>
          </Field>
          <Field as="select" label="Printer connection" value={invoice.printerMode || 'standard'} onChange={(event) => setInvoice((current) => ({ ...current, printerMode: event.target.value }))}>
            <option value="standard">Standard Print</option><option value="rawbt">Direct Bluetooth (RawBT)</option><option value="webBluetooth">Web Bluetooth</option>
          </Field>
          <Button type="button" variant="secondary" onClick={testPrinter} className="self-end">Test Print</Button>
          <p className="self-center text-xs text-slate-400" role="status">Printer status: {printerStatus}</p>
          <fieldset className="sm:col-span-2">
            <legend className="field-label">Templates available to staff</legend>
            <p className="mb-3 text-xs text-slate-500">Choose which print layouts workers can use. At least one template must remain enabled.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TEMPLATES.map((template) => (
                <label key={template.id} className="flex items-start gap-2 rounded-lg border border-white/10 bg-ink-950/50 p-3 text-sm text-slate-200">
                  <input type="checkbox" checked={allowedTemplates.includes(template.id)} disabled={allowedTemplates.length === 1 && allowedTemplates.includes(template.id)} onChange={() => toggleTemplate(template.id)} className="mt-0.5 accent-cyan-400" />
                  <span>{template.name}<span className="ml-1 text-xs text-slate-500">{template.paper}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold text-white mb-1">Legal information</h2>
        <p className="mb-3 text-sm text-slate-400">Review how account and store data is handled, and the terms for using MEDIVEU ERP.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate?.('privacy')}>Privacy Policy</Button>
          <Button type="button" variant="secondary" onClick={() => navigate?.('terms')}>Terms &amp; Conditions</Button>
        </div>
      </Card>

      {Capacitor.isNativePlatform() && <Card className="p-5">
        <h2 className="font-bold text-white mb-1">App Version &amp; App Update</h2>
        <p className="text-sm text-slate-400">Android app version {installedVersion}. Check for and install APK updates here.</p>
        <UpdateActions />
      </Card>}

      <Card className="p-5">
        <h2 className="font-bold text-white mb-1">Backup & restore</h2>
        <p className="text-sm text-slate-400 mb-4">Download your full data as a ZIP (CSV + JSON) or restore from a JSON backup.</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <Button variant="secondary" onClick={exportBackup}><Download size={16} /> Download Backup</Button>
          <label className="btn-secondary cursor-pointer">
            <Upload size={16} /> Restore from JSON
            <input type="file" accept=".json,application/json" onChange={importBackup} className="sr-only" />
          </label>
        </div>
      </Card>

    </form>
  );
}
