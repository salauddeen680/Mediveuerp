import React, { Suspense, lazy, useState, useEffect } from 'react';
import { auth, db } from '../firebase';
import { storeCollection, storeDocument } from '../lib/storeAccess';
import { collection, getDocs, addDoc, updateDoc, deleteDoc, doc, increment, serverTimestamp } from 'firebase/firestore';
import ConfirmDialog from './ConfirmDialog';
import { Package, Plus, Search, AlertTriangle, Trash2, Edit2, ShieldAlert, ScanLine, Loader2, X, Printer } from 'lucide-react';
import BarcodeLabels from './BarcodeLabels';
import { readableFirebaseError } from '../lib/firebaseError';
import ImportPurchaseBill from './ImportPurchaseBill';
import B2BBillImport from './B2BBillImport';
import FastProductSearch from './FastProductSearch';
import RecordExportButtons from './RecordExportButtons';
import Sections, { useSections } from './Sections';
import { getApiUrl } from '../lib/api';
import { CameraSource, compressImage, pickImage } from '../lib/imageScan';
import { lockBodyScroll } from './ui';
import { normalizeGstRate } from '../lib/invoice';

const BarcodeScanner = lazy(() => import('./BarcodeScanner'));
const SmartPackScannerModal = lazy(() => import('./SmartPackScannerModal'));
const InventoryUpgrades = lazy(() => import('./InventoryUpgrades'));

function barcodeValues(rawValue) {
  const raw = String(rawValue || '').trim();
  const values = [raw];
  const addFields = (parsed) => {
    ['barcode', 'gtin', 'ean', 'upc', 'code', 'sku', 'productCode', 'productId', 'id'].forEach((key) => {
      if (parsed?.[key] != null) values.push(String(parsed[key]).trim());
    });
  };
  try {
    addFields(JSON.parse(raw));
  } catch {
    try {
      const parsedUrl = new URL(raw);
      ['barcode', 'gtin', 'ean', 'upc', 'code', 'sku', 'productCode', 'productId', 'id'].forEach((key) => {
        const value = parsedUrl.searchParams.get(key);
        if (value) values.push(value.trim());
      });
    } catch {}
  }
  return [...new Set(values.filter(Boolean))];
}

const emptyInventoryForm = (overrides = {}) => ({ name: '', barcode: '', sku: '', category: '', unit: 'piece', manufacturer: '', packSize: '', unitsPerPack: '', composition: '', schedule: '', model: '', serialNumber: '', warranty: '', size: '', color: '', mfgDate: '', hsn: '', batchNo: '', expiryDate: '', qty: '', minStock: 10, rate: '', sellingPrice: '', mrp: '', gstPercent: 12, ...overrides });

export default function Inventory({ user, storeType = 'pharmacy', canEdit = true, canDeleteOrAdjust = false, canViewPurchaseRateAndProfit = false, showToast, initialBarcode = '' }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const { sections, error: sectionsError, reload: reloadSections } = useSections(user?.storeId);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [duplicateLabel, setDuplicateLabel] = useState(null);
  const [showBarcodeLabels, setShowBarcodeLabels] = useState(false);
  const [showInventoryUpgrades, setShowInventoryUpgrades] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState(() => new Set());
  const labelPickerRef = React.useRef(null);
  
  // Modals & Form States
  const [showModal, setShowModal] = useState(false);
  const [packScannerOpen, setPackScannerOpen] = useState(false);
  const [editItemId, setEditItemId] = useState(null);
  const [formData, setFormData] = useState(() => emptyInventoryForm());
  const [saving, setSaving] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const retailMode = storeType !== 'pharmacy';
  const itemLabel = retailMode ? 'Product' : 'Medicine';
  const itemLabelPlural = retailMode ? 'products' : 'medicines';

  const selectedLowStockItems = items.filter((item) => selectedOrderIds.has(item.id) && Number(item.qty || 0) <= Number(item.minStock ?? 10));
  const sendOrderOnWhatsApp = () => {
    const groups = new Map();
    selectedLowStockItems.forEach((item) => {
      const supplier = item.supplierName || item.supplier || item.supplierId || 'Unassigned supplier';
      const rows = groups.get(supplier) || [];
      const minimum = Number(item.minStock ?? 10);
      rows.push(`• ${item.name}: ${Math.max(1, minimum * 2 - Number(item.qty || 0))} ${item.unit || 'units'} (stock ${Number(item.qty || 0)})`);
      groups.set(supplier, rows);
    });
    const message = `Purchase order request\n${Array.from(groups, ([supplier, rows]) => `${supplier}\n${rows.join('\n')}`).join('\n\n')}`;
    if (message.trim()) window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  };

  const handledInitialBarcode = React.useRef('');

  useEffect(() => {
    if (!initialBarcode) {
      handledInitialBarcode.current = '';
      return;
    }
    if (loading || handledInitialBarcode.current === initialBarcode) return;
    handledInitialBarcode.current = initialBarcode;
    setEditItemId(null);
    setFormData(emptyInventoryForm({ barcode: initialBarcode }));
    setShowModal(true);
    void handleScanBarcode(initialBarcode);
  }, [initialBarcode, loading]);

  useEffect(() => {
    if (!showModal) return undefined;
    const releaseScrollLock = lockBodyScroll();
    const onEscape = (event) => { if (event.key === 'Escape') setShowModal(false); };
    const onHardwareBack = (event) => {
      event.preventDefault();
      setShowModal(false);
    };
    window.addEventListener('keydown', onEscape);
    window.addEventListener('mediveu:back', onHardwareBack);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onEscape);
      window.removeEventListener('mediveu:back', onHardwareBack);
    };
  }, [showModal]);

  // Firebase Realtime Listener
  useEffect(() => {
    if (!user?.uid || !user?.storeId) return undefined;
    setLoading(true);
    setLoadError('');
    let active = true;
    getDocs(storeCollection(user.storeId, 'inventory')).then((snapshot) => {
      if (!active) return;
      setItems(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
      setLoading(false);
    }).catch((error) => {
      if (!active) return;
      setLoadError(readableFirebaseError(error, 'Inventory could not be loaded.'));
      setLoading(false);
    });
    return () => { active = false; };
  }, [user?.uid, user?.storeId, retryKey]);

  // Form Submit (Add ya Edit)
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!String(formData.name || '').trim()) return showToast?.(`${itemLabel} name is required.`, 'error');

    setSaving(true);
    try {
        const previousItem = items.find((item) => item.id === editItemId);
        const batches = previousItem?.batches?.length ? previousItem.batches : (formData.batchNo ? [{ batchNo: String(formData.batchNo).trim().toUpperCase(), expiryDate: formData.expiryDate || '', qty: Number(formData.qty) || 0, mrp: Number(formData.mrp) || 0, purchasePrice: Number(formData.rate) || 0 }] : []);
        const payload = {
          name: formData.name.trim(),
        barcode: String(formData.barcode || '').trim(),
        sku: String(formData.sku || '').trim(), category: String(formData.category || '').trim(), unit: String(formData.unit || 'piece').trim(),
        manufacturer: formData.manufacturer || '', packSize: formData.packSize || '', unitsPerPack: Number(formData.unitsPerPack) || 0, composition: formData.composition || '', mfgDate: formData.mfgDate || '',
        schedule: formData.schedule || '', model: formData.model || '', serialNumber: formData.serialNumber || '', warranty: formData.warranty || '', size: formData.size || '', color: formData.color || '',
        hsn: formData.hsn || '',
        batchNo: String(formData.batchNo || '').trim().toUpperCase(),
        expiryDate: String(formData.expiryDate || '').trim(),
        qty: Number(formData.qty) || 0,
        minStock: Number(formData.minStock ?? 10),
        batches,
        rate: Number(formData.rate) || 0,
        sellingPrice: Number(formData.sellingPrice) || 0,
        mrp: Number(formData.mrp) || 0,
        gstPercent: normalizeGstRate(formData.gstPercent === '' || formData.gstPercent == null ? 12 : formData.gstPercent),
        updatedAt: serverTimestamp()
      };

      if (editItemId) {
        await updateDoc(storeDocument(user.storeId, 'inventory', editItemId), payload);
      } else {
        await addDoc(storeCollection(user.storeId, 'inventory'), {
          ...payload,
          createdAt: serverTimestamp()
        });
      }

      setShowModal(false);
      setEditItemId(null);
      setFormData(emptyInventoryForm());
      setRetryKey((key) => key + 1);
      showToast?.(`${itemLabel} saved successfully.`, 'success');
    } catch (error) {
      showToast?.(readableFirebaseError(error, 'Inventory item could not be saved.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item) => {
    setEditItemId(item.id);
    setFormData({
      ...emptyInventoryForm(),
      name: item.name || '',
      barcode: item.barcode || '',
      sku: item.sku || '', category: item.category || '', unit: item.unit || 'piece',
      manufacturer: item.manufacturer || '',       packSize: item.packSize || '', unitsPerPack: item.unitsPerPack || '', composition: item.composition || '', mfgDate: item.mfgDate || '',
      schedule: item.schedule || '', model: item.model || '', serialNumber: item.serialNumber || item.imei || '', warranty: item.warranty || '', size: item.size || '', color: item.color || '',
      hsn: item.hsn || '',
      batchNo: item.batchNo || '',
      expiryDate: item.expiryDate || '',
      qty: item.qty || 0,
      minStock: item.minStock ?? 10,
      rate: item.rate || 0,
      sellingPrice: item.sellingPrice || 0,
      mrp: item.mrp || 0,
      gstPercent: item.gstPercent ?? 12
    });
    setShowModal(true);
  };

  const handleScanBarcode = async (barcode) => {
    const values = barcodeValues(barcode);
    const codes = values.map((value) => value.toLowerCase());
    const match = items.find((item) => [item.barcode, item.sku, item.productCode, item.id]
      .some((value) => value && codes.includes(String(value).trim().toLowerCase())));
    if (match) {
      handleEdit(match);
      showToast?.('Existing product loaded from stock', 'success');
      return;
    }
    const code = values.find((value) => /^\d{8,14}$/.test(value)) || values[0] || '';
    setFormData((current) => ({ ...current, barcode: code }));
    if (!/^\d{8,14}$/.test(code)) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in again to look up this barcode.');
      const response = await fetch(getApiUrl('/api/scan-medicine-label'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'barcode-lookup', barcode: code }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Barcode lookup failed.');
      if (!result.found) {
        showToast?.('No public product details found. Barcode saved; enter the remaining fields manually or scan the pack photo.', 'error');
        return;
      }
      const product = result.product || {};
      const populated = Object.fromEntries(Object.entries({ name: product.name || product.productName, manufacturer: product.manufacturer || product.brand, category: product.category, packSize: product.packSize, unit: product.unit, barcode: code }).filter(([, value]) => String(value || '').trim()));
      setFormData((current) => ({ ...current, ...populated }));
      showToast?.("Barcode scanned! For MRP, Batch & Expiry, tap 'Scan Pack Photo (AI Auto-Fill)' or enter manually.", 'success');
    } catch (error) {
      showToast?.(error.message || 'Barcode lookup failed. You can enter product details manually.', 'error');
    }
  };

  const applyScannedLabel = (label, item = null) => {
    const monthDate = (value) => {
      const raw = String(value || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
      const match = raw.match(/^(\d{1,2})[/.\-](\d{2}|\d{4})$/);
      if (!match) return '';
      const month = match[1].padStart(2, '0');
      const year = match[2].length === 2 ? `20${match[2]}` : match[2];
      const finalDay = new Date(Number(year), Number(month), 0).getDate();
      return `${year}-${month}-${String(finalDay).padStart(2, '0')}`;
    };
    setEditItemId(item?.id || null);
    const populated = {
      name: label.name || label.productName || label.medicineName || item?.name || '',
      barcode: label.barcode || label.gtin || label.ean || item?.barcode || '',
      sku: label.sku || label.productCode || item?.sku || '',
      category: label.category || item?.category || '',
      unit: label.unit || item?.unit || 'piece',
      manufacturer: label.brand || label.manufacturer || label.company || item?.manufacturer || '',
      packSize: label.packSize || item?.packSize || '',
      composition: retailMode ? '' : (label.composition || label.salt || item?.composition || ''),
      mfgDate: label.mfgDate || label.manufactureDate || item?.mfgDate || '',
      hsn: label.hsn || label.hsnCode || item?.hsn || '',
      batchNo: label.batchNumber || label.batch || label.batchNo || item?.batchNo || '',
      expiryDate: monthDate(label.expiryDate || label.expiry) || item?.expiryDate || '',
      qty: item?.qty ?? '',
      rate: label.rate ?? label.purchaseRate ?? item?.rate ?? '',
      sellingPrice: label.sellingPrice ?? label.price ?? item?.sellingPrice ?? '',
      mrp: label.mrp ?? item?.mrp ?? '',
      gstPercent: label.gstPercent ?? label.gst ?? item?.gstPercent ?? 12,
    };
    setFormData(emptyInventoryForm(populated));
    setDuplicateLabel(null);
    setShowModal(true);
    const fields = Object.entries(populated).filter(([, value]) => String(value ?? '').trim()).map(([key]) => key);
    if (fields.length) showToast?.(`Filled ${fields.join(', ')}`, 'success');
  };

  const processLabelFile = async (image) => {
    setScanBusy(true); setScanError('');
    try {
      const compressed = await compressImage(image);
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The selected photo could not be read.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.readAsDataURL(compressed);
      });
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again and retry.');
      let response;
      try {
        response = await fetch(getApiUrl('/api/scan-medicine-label'), {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ fileData: base64, mimeType: 'image/jpeg' }),
        });
      } catch { throw new Error('Could not reach medicine label scanning. Check your connection and try again.'); }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The medicine label could not be scanned.');
      if (!result.name && !result.barcode) throw new Error('No medicine details could be read. Try a clearer photo.');
      const scannedCode = String(result.barcode || '').trim().toLowerCase();
      const existing = scannedCode && items.find((entry) => [entry.barcode, entry.sku, entry.productCode]
        .some((value) => String(value || '').trim().toLowerCase() === scannedCode));
      if (existing) setDuplicateLabel({ label: result, item: existing });
      else applyScannedLabel(result);
    } catch (error) {
      setScanError(error.message || 'The label could not be scanned.');
    } finally { setScanBusy(false); }
  };

  const scanMedicineLabel = async (source) => {
    setScanError('');
    try {
      const image = await pickImage(source, labelPickerRef);
      if (image) await processLabelFile(image);
    } catch (error) {
      if (!error?.message?.toLowerCase().includes('cancel')) setScanError(error.message || 'Camera or gallery could not open. Check app permissions.');
    }
  };

  const handleDelete = (id) => setPendingDeleteId(id);

  const confirmDelete = async () => {
    if (!pendingDeleteId) return;
    setDeleteBusy(true);
    try {
      await deleteDoc(storeDocument(user.storeId, 'inventory', pendingDeleteId));
      setRetryKey((key) => key + 1);
    } catch (error) {
      showToast?.(readableFirebaseError(error, 'Inventory item could not be deleted.'), 'error');
    } finally {
      setDeleteBusy(false);
      setPendingDeleteId(null);
    }
  };

  // 🔥 MARG ERP SMART EXPIRY STATUS CHECKER 🔥
  const getExpiryStatus = (expDateStr) => {
    if (!expDateStr) return { status: 'NORMAL', text: 'N/A', badgeClass: 'text-slate-400' };
    
    const today = new Date();
    const expDate = new Date(expDateStr);
    const diffTime = expDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays <= 0) {
      return { status: 'EXPIRED', text: 'EXPIRED', badgeClass: 'bg-red-500/20 text-red-400 border border-red-500/30' };
    } else if (diffDays <= 90) {
      return { status: 'NEAR_EXPIRY', text: `Exp in ${diffDays}d`, badgeClass: 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30' };
    }
    return { status: 'VALID', text: expDateStr, badgeClass: 'text-slate-300' };
  };

  const filteredItems = items.filter((item) =>
    (!sectionFilter || item.category === sectionFilter) &&
    [item.name, item.batchNo, item.barcode, item.sku, item.category].some((value) => String(value || '').toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="min-h-screen w-full min-w-0 bg-slate-900 p-4 text-slate-300 font-sans md:p-8">
      
      {/* HEADER */}
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center mb-6 bg-slate-800 p-5 rounded-xl border border-slate-700 shadow-lg">
        <div>
          <h2 className="mb-1 flex min-w-0 flex-wrap items-center text-xl font-black text-white sm:text-2xl">
            <Package className="mr-3 shrink-0 text-blue-400" size={28} /> <span className="min-w-0 break-words">{retailMode ? 'Retail Products & Stock' : 'Pharma Inventory & Stock'}</span>
          </h2>
          <p className="text-xs font-semibold text-slate-400">Total Items: {items.length} | Realtime stock updates active</p>
        </div>
        
        <div className="flex flex-wrap gap-3 w-full md:w-auto mt-4 md:mt-0">
          <div className="relative flex-grow md:flex-grow-0">
            <Search className="absolute left-3 top-2.5 text-slate-500" size={18} />
            <input 
              type="text" 
              placeholder={`Search ${itemLabel.toLowerCase()} / SKU / barcode...`}
              className="w-full md:w-72 bg-slate-900 border border-slate-600 rounded-lg pl-10 pr-4 py-2 outline-none focus:border-blue-500 text-white transition-colors"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
          <button type="button" onClick={() => setShowBarcodeLabels(true)} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-bold text-slate-100 hover:bg-white/5"><Printer size={17} /> Barcode labels</button>
          {canEdit && <button type="button" onClick={() => setShowInventoryUpgrades((open) => !open)} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-sky-500/40 px-3 py-2 text-sm font-bold text-sky-200 hover:bg-sky-500/10">Master catalog / Bulk import</button>}
          <button type="button" disabled={!selectedLowStockItems.length} onClick={sendOrderOnWhatsApp} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Send reorder on WhatsApp ({selectedLowStockItems.length})</button>
          <FastProductSearch inventory={items} retailMode={retailMode} canEdit={canDeleteOrAdjust} canQuickStock={canEdit} onEdit={handleEdit} onQuickStock={async (item, amount) => {
            try {
              await updateDoc(storeDocument(user.storeId, 'inventory', item.id), { qty: increment(amount), updatedAt: serverTimestamp() });
              setRetryKey((key) => key + 1);
              showToast?.(`${amount} added to ${item.name}.`);
            } catch (error) {
              showToast?.(readableFirebaseError(error, 'Stock could not be updated.'), 'error');
            }
          }} />
          {canEdit && <B2BBillImport user={user} storeType={storeType} showToast={showToast} canEdit={canEdit} canManageKhata={user?.permissions?.canManageKhata === true || user?.role === 'owner'} />}
          <RecordExportButtons user={user} type="inventory" canViewPurchaseRateAndProfit={canViewPurchaseRateAndProfit} showToast={showToast} />
          {canEdit && <ImportPurchaseBill user={user} storeType={storeType} showToast={showToast} canEdit={canEdit} canViewPurchaseRateAndProfit={canViewPurchaseRateAndProfit} canManageKhata={user?.permissions?.canManageKhata === true || user?.role === 'owner'} />}
          {canEdit && <button
            onClick={() => { setEditItemId(null); setFormData(emptyInventoryForm()); setShowModal(true); }}
            className="flex items-center bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-bold shadow-md transition-colors shrink-0"
          >
            <Plus size={18} className="mr-2"/> Add {itemLabel}
          </button>}
        </div>
      </div>

      {showInventoryUpgrades && <Suspense fallback={<div className="mx-auto mb-4 max-w-7xl rounded-xl border border-slate-700 bg-slate-800 p-4 text-sm text-slate-400">Loading catalog tools…</div>}><InventoryUpgrades storeId={user.storeId} storeType={storeType} canEdit={canEdit} showToast={showToast} onAdded={() => setRetryKey((key) => key + 1)} /></Suspense>}
      <div className="mx-auto mb-4 max-w-7xl"><Sections storeId={user.storeId} sections={sections} error={sectionsError} value={sectionFilter} onChange={setSectionFilter} canManage={user.role === 'owner'} showToast={showToast} onSaved={reloadSections} /></div>
      {scanError && <p role="alert" className="mx-auto mb-4 max-w-7xl rounded-lg border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{scanError}</p>}
      {duplicateLabel && <section role="status" className="mx-auto mb-4 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4"><div><p className="font-bold text-amber-100">Barcode already in inventory: {duplicateLabel.item.name}</p><p className="mt-1 text-xs text-amber-100/70">Choose whether to update the existing record or add the scanned product as a new batch.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => applyScannedLabel(duplicateLabel.label, duplicateLabel.item)} className="rounded-lg bg-amber-300 px-3 py-2 text-sm font-bold text-slate-950">Update Existing Stock</button><button type="button" onClick={() => applyScannedLabel(duplicateLabel.label)} className="rounded-lg border border-amber-200/30 px-3 py-2 text-sm font-bold text-amber-100">Add New Batch</button><button type="button" onClick={() => setDuplicateLabel(null)} className="rounded-lg px-3 py-2 text-sm text-slate-300">Dismiss</button></div></section>}
      {/* INVENTORY TABLE */}
      <div className="max-w-7xl mx-auto bg-slate-800 rounded-xl border border-slate-700 shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-900 text-slate-400 text-xs uppercase tracking-wider">
              <tr>
                <th className="p-4 font-bold border-b border-slate-700">{itemLabel} Name</th>
                <th className="p-4 font-bold border-b border-slate-700">Barcode</th>
                <th className="p-4 font-bold border-b border-slate-700">SKU</th>
                <th className="p-4 font-bold border-b border-slate-700">Batch No</th>
                <th className="p-4 font-bold border-b border-slate-700">Expiry Date</th>
                <th className="p-4 font-bold border-b border-slate-700 text-center">Stock (Qty)</th>
                {canViewPurchaseRateAndProfit && <th className="p-4 font-bold border-b border-slate-700 text-right">Purchase Rate</th>}
                <th className="p-4 font-bold border-b border-slate-700 text-right">MRP</th>
                <th className="p-4 font-bold border-b border-slate-700 text-center">GST %</th>
                <th className="p-4 font-bold border-b border-slate-700 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/50 text-sm">
              {loading ? (
                <tr><td colSpan={canViewPurchaseRateAndProfit ? 10 : 9} className="p-8 text-center text-slate-500 font-bold">Loading Inventory...</td></tr>
              ) : loadError ? (
                <tr><td colSpan={canViewPurchaseRateAndProfit ? 10 : 9} role="alert" className="p-8 text-center text-red-300">{loadError} <button type="button" onClick={() => setRetryKey((key) => key + 1)} className="ml-2 text-brand-sky underline">Retry</button></td></tr>
              ) : filteredItems.length === 0 ? (
                <tr><td colSpan={canViewPurchaseRateAndProfit ? 10 : 9} className="p-8 text-center text-slate-500 font-bold">No {itemLabelPlural} found. Click "Add {itemLabel}" to add stock.</td></tr>
              ) : (
                filteredItems.map((item) => {
                  const expInfo = getExpiryStatus(item.expiryDate);
                  const isLowStock = Number(item.qty || 0) <= Number(item.minStock ?? 10);

                  return (
                    <tr key={item.id} className="hover:bg-slate-700/20 transition-colors">
                      <td className="p-4 font-black text-white"><div className="flex items-center gap-2">{isLowStock && <input type="checkbox" aria-label={`Select ${item.name} for supplier reorder`} checked={selectedOrderIds.has(item.id)} onChange={(event) => { const { checked } = event.target; setSelectedOrderIds((previous) => { const next = new Set(previous); if (checked) next.add(item.id); else next.delete(item.id); return next; }); }} />}<span>{item.name}</span></div></td>
                      <td className="p-4 font-mono text-xs text-slate-400">{item.barcode || '—'}</td>
                      <td className="p-4 font-mono text-xs text-slate-400">{item.sku || '—'}</td>
                      <td className="p-4 font-bold text-slate-300 uppercase">{item.batchNo || 'N/A'}</td>
                      <td className="p-4">
                        <span className={`px-2.5 py-1 rounded text-xs font-bold ${expInfo.badgeClass}`}>
                          {expInfo.text}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-black ${isLowStock ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-slate-900 text-emerald-400'}`}>
                          {item.qty} {isLowStock && <AlertTriangle size={12} className="inline" aria-label="Low stock" />}
                        </span>
                      </td>
                      {canViewPurchaseRateAndProfit && <td className="p-4 text-right font-semibold">₹{Number.isFinite(Number(item.rate)) ? Number(item.rate).toFixed(2) : '0.00'}</td>}
                      <td className="p-4 text-right font-bold text-white">₹{Number.isFinite(Number(item.mrp)) ? Number(item.mrp).toFixed(2) : '0.00'}</td>
                      <td className="p-4 text-center font-semibold">{item.gstPercent}%</td>
                      <td className="p-4 text-center">
                        {canDeleteOrAdjust ? <div className="flex items-center justify-center gap-2">
                          <button type="button" onClick={() => handleEdit(item)} aria-label={`Edit ${item.name}`} className="min-h-10 min-w-10 rounded p-1.5 text-blue-400 hover:bg-slate-700 hover:text-blue-300"><Edit2 size={16} /></button>
                          <button type="button" onClick={() => handleDelete(item.id)} aria-label={`Delete ${item.name}`} className="min-h-10 min-w-10 rounded p-1.5 text-red-400 hover:bg-slate-700 hover:text-red-300"><Trash2 size={16} /></button>
                        </div> : <span className="text-xs text-slate-500">{canEdit ? 'Add stock only' : 'View only'}</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT MEDICINE MODAL */}
      {canEdit && showModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-black/60 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-3">
          <div className="flex max-h-[88dvh] w-full max-w-lg min-w-0 flex-col overflow-hidden overscroll-contain rounded-xl border border-slate-600 bg-slate-800 shadow-2xl">
            <div className="shrink-0 border-b border-slate-700 bg-slate-900 p-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center">
                <Package size={20} className="mr-2 text-blue-400"/> {editItemId ? `Edit ${itemLabel}` : `Add New ${itemLabel}`}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Close product form"><X size={20} /></button>
            </div>
            
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 pb-6">
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase mb-1">{itemLabel} Name *</label>
                <input 
                  type="text" required
                  className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-bold uppercase outline-none focus:border-blue-500" 
                  value={formData.name} 
                  onChange={e => setFormData({...formData, name: e.target.value})} 
                  placeholder={retailMode ? 'e.g. Coffee Mug' : 'e.g. PARACETAMOL 650MG'}
                />
              </div>

              <div>
                <label htmlFor="inventory-barcode" className="block text-xs font-bold text-slate-400 uppercase mb-1">Barcode</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="inventory-barcode"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    className="min-w-0 flex-1 bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-mono outline-none focus:border-blue-500"
                    value={formData.barcode}
                    onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!e.nativeEvent.isComposing && e.keyCode !== 229) void handleScanBarcode(e.currentTarget.value.trim());
                      }
                    }}
                    placeholder="Scan or enter barcode"
                  />
                  <Suspense fallback={<span className="text-xs text-slate-500">Loading scanner…</span>}><BarcodeScanner buttonLabel="Scan Barcode" onScan={handleScanBarcode} /></Suspense>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setPackScannerOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-xs font-bold text-emerald-200"><ScanLine size={14} /> Scan Pack to Auto-Fill</button>
                  <button type="button" disabled={scanBusy} onClick={() => scanMedicineLabel(CameraSource.CAMERA)} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-sky/30 bg-brand-sky/10 px-3 py-2 text-xs font-bold text-brand-sky disabled:opacity-50">{scanBusy ? <Loader2 size={14} className="animate-spin" /> : <ScanLine size={14} />} Scan Pack / Label (AI Auto-Fill)</button>
                  <button type="button" disabled={scanBusy} onClick={() => scanMedicineLabel(CameraSource.PHOTOS)} className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-50">Choose label photo</button>
                </div>
                <input ref={labelPickerRef} type="file" accept="image/*,.jpg,.jpeg,.png,.webp,.heic" className="sr-only" aria-label="Choose product label photo" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) processLabelFile(file); }} />
                <p className="mt-1 text-[11px] text-slate-500">Barcode readers enter the code automatically when they send Enter.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-bold text-slate-400 uppercase">SKU / Product code<input value={formData.sku} onChange={(event) => setFormData({ ...formData, sku: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" autoComplete="off" /></label>
                <label className="text-xs font-bold text-slate-400 uppercase">Category / section<input list="inventory-sections" value={formData.category} onChange={(event) => setFormData({ ...formData, category: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /><datalist id="inventory-sections">{sections.map((section) => <option key={section.id} value={section.name} />)}</datalist></label>
                <label className="text-xs font-bold text-slate-400 uppercase">Unit<input list="inventory-units" value={formData.unit} onChange={(event) => setFormData({ ...formData, unit: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder="piece, pack, kg…" /><datalist id="inventory-units">{(retailMode ? ['pcs', 'pack', 'kg', 'gm', 'ltr'] : ['strip', 'tablet', 'pcs', 'pack']).map((unit) => <option key={unit} value={unit} />)}</datalist></label>
                <label className="text-xs font-bold text-slate-400 uppercase">{retailMode ? 'Brand / Manufacturer' : 'Manufacturer'}<input value={formData.manufacturer} onChange={(event) => setFormData({ ...formData, manufacturer: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label>
                <label className="text-xs font-bold text-slate-400 uppercase">Pack size<input value={formData.packSize} onChange={(event) => setFormData({ ...formData, packSize: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder={retailMode ? 'e.g. 500 g or 1 unit' : 'e.g. 10 tablets'} /></label>
                {!retailMode && <label className="text-xs font-bold text-slate-400 uppercase">Units per pack<input type="number" min="1" value={formData.unitsPerPack} onChange={(event) => setFormData({ ...formData, unitsPerPack: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder="e.g. 10" /></label>}
                {!retailMode && <label className="col-span-2 text-xs font-bold text-slate-400 uppercase">Composition / salts<input value={formData.composition} onChange={(event) => setFormData({ ...formData, composition: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label>}
                {!retailMode && <label className="text-xs font-bold text-slate-400 uppercase">Manufacturing date<input value={formData.mfgDate} onChange={(event) => setFormData({ ...formData, mfgDate: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder="MM/YYYY" /></label>}
                {!retailMode && <label className="text-xs font-bold text-slate-400 uppercase">Schedule / Rx<input value={formData.schedule} onChange={(event) => setFormData({ ...formData, schedule: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder="e.g. Schedule H" /></label>}
                {['electronics', 'hardware'].includes(storeType) && <><label className="text-xs font-bold text-slate-400 uppercase">Model<input value={formData.model} onChange={(event) => setFormData({ ...formData, model: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label><label className="text-xs font-bold text-slate-400 uppercase">Serial / IMEI<input value={formData.serialNumber} onChange={(event) => setFormData({ ...formData, serialNumber: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label></>}
                {storeType === 'garments' && <><label className="text-xs font-bold text-slate-400 uppercase">Size<input value={formData.size} onChange={(event) => setFormData({ ...formData, size: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label><label className="text-xs font-bold text-slate-400 uppercase">Color<input value={formData.color} onChange={(event) => setFormData({ ...formData, color: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" /></label></>}
                {['electronics', 'hardware', 'garments'].includes(storeType) && <label className="text-xs font-bold text-slate-400 uppercase">Warranty period<input value={formData.warranty} onChange={(event) => setFormData({ ...formData, warranty: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white" placeholder="e.g. 12 months" /></label>}
              </div>

              {!retailMode && <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Batch Number</label>
                  <input 
                    type="text" 
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white uppercase outline-none focus:border-blue-500" 
                    value={formData.batchNo} 
                    onChange={e => setFormData({...formData, batchNo: e.target.value})} 
                    placeholder="Optional — leave blank if not printed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Expiry Date</label>
                  <input 
                    type="date" 
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white outline-none focus:border-blue-500" 
                    value={formData.expiryDate} 
                    onChange={e => setFormData({...formData, expiryDate: e.target.value})} 
                  />
                </div>
              </div>}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Quantity</label>
                  <input 
                    type="number" min="0" inputMode="numeric"
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-bold outline-none focus:border-blue-500" 
                    value={formData.qty} 
                    onChange={e => setFormData({...formData, qty: e.target.value})} 
                    placeholder="0"
                  />
                </div>
                <label className="block text-xs font-bold text-slate-400 uppercase">Minimum stock<input type="number" min="0" value={formData.minStock} onChange={(event) => setFormData({ ...formData, minStock: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-white" /></label>
                {canViewPurchaseRateAndProfit && <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Rate (Purchase)</label>
                  <input type="number" min="0" step="0.01" className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-bold outline-none focus:border-blue-500" value={formData.rate} onChange={e => setFormData({...formData, rate: e.target.value})} placeholder="0.00" />
                </div>}
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Selling Price</label>
                  <input type="number" min="0" step="0.01" className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-bold outline-none focus:border-blue-500" value={formData.sellingPrice} onChange={e => setFormData({...formData, sellingPrice: e.target.value})} placeholder="0.00" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">MRP</label>
                  <input 
                    type="number" 
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white font-bold outline-none focus:border-blue-500" 
                    value={formData.mrp} 
                    onChange={e => setFormData({...formData, mrp: e.target.value})} 
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase mb-1">HSN Code</label>
                  <input 
                    type="text" 
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white outline-none focus:border-blue-500" 
                    value={formData.hsn} 
                    onChange={e => setFormData({...formData, hsn: e.target.value})} 
                    placeholder="3004"
                  />
                </div>
                <div>
                  <label htmlFor="inventory-gst-percent" className="block text-xs font-bold text-slate-400 uppercase mb-1">GST % · any rate from 0 to 100</label>
                  <input id="inventory-gst-percent" type="number" min="0" max="100" step="any" inputMode="decimal" className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white outline-none focus:border-blue-500 font-bold" value={formData.gstPercent} onChange={(event) => setFormData({ ...formData, gstPercent: event.target.value === '' ? '' : normalizeGstRate(event.target.value) })} />
                  <div className="mt-2 flex flex-wrap gap-2" aria-label="GST rate presets">
                    {[0, 5, 12, 18, 28].map((rate) => <button key={rate} type="button" aria-pressed={Number(formData.gstPercent) === rate} onClick={() => setFormData({ ...formData, gstPercent: rate })} className="rounded-md border border-slate-600 px-2 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700">{rate}%</button>)}
                  </div>
                </div>
              </div>

              </div>
              <div className="shrink-0 border-t border-slate-700 bg-slate-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex gap-3">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 rounded-lg bg-slate-700 py-2.5 font-bold text-white transition-colors hover:bg-slate-600">Cancel</button>
                <button type="submit" disabled={saving} aria-busy={saving} className="flex-1 rounded-lg bg-blue-600 py-2.5 font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60">{saving ? 'Saving…' : 'Save Product'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {packScannerOpen && <Suspense fallback={null}><SmartPackScannerModal onComplete={(scan) => { applyScannedLabel({ name: scan.name, mrp: scan.mrp, batchNo: scan.batchNo, expiryDate: scan.expiryDate, composition: scan.saltComposition, packSize: scan.packSize }); setPackScannerOpen(false); }} onSkip={(scan) => { if (scan.name || scan.mrp != null || scan.batchNo || scan.expiryDate) applyScannedLabel({ name: scan.name, mrp: scan.mrp, batchNo: scan.batchNo, expiryDate: scan.expiryDate, composition: scan.saltComposition, packSize: scan.packSize }); setPackScannerOpen(false); }} onClose={() => setPackScannerOpen(false)} /> </Suspense>}
      {showBarcodeLabels && <BarcodeLabels items={items} onClose={() => setShowBarcodeLabels(false)} />}
      <ConfirmDialog isOpen={Boolean(pendingDeleteId)} title="Delete medicine?" message="Are you sure you want to delete this medicine?" confirmLabel="Delete" busy={deleteBusy} onConfirm={confirmDelete} onCancel={() => setPendingDeleteId(null)} />

    </div>
  );
}
