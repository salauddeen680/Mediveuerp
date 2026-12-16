import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { collection, doc, getDocs, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Save, Printer, FileDown, Share2, LayoutTemplate, FilePlus2, Lock, PencilLine, Keyboard, Mic, FileText, Maximize2, ZoomIn, ZoomOut, X, ScanLine } from 'lucide-react';
import { db } from '../../firebase';
import { storeCollection, storeDocument } from '../../lib/storeAccess';
import { Button, Card, cn, lockBodyScroll } from '../ui';
import ItemsEditor, { fromInventory, ProductSearch } from './ItemsEditor';
import VoiceBillingAssistant from './VoiceBillingAssistant';
import TemplatePicker from './TemplatePicker';
import InvoicePreview from '../invoice-templates/InvoicePreview';
import { getTemplate, ACCENTS } from '../invoice-templates';
import { calcLine, calcTotals, emptyItem, nextInvoiceNumber, nextOfflineInvoiceNumber, documentLabel, normalizeBuyerDetails, normalizeGstRate } from '../../lib/invoice';
import { stockChanges, validateLines } from '../../lib/billRevision';
import { calculateLoyaltyPoints } from '../../lib/phase3';
import { formatMoney, todayISO, toNumber } from '../../lib/format';
import { isPlanBlocked } from '../../lib/plan';
import { downloadPdf, printInvoice, shareInvoice } from './exportInvoice';
import ShareSheet from './ShareSheet';
import FastProductSearch from '../FastProductSearch';
import Sections, { useSections } from '../Sections';
import B2BBillShare from './B2BBillShare';
import { isFirebaseUid } from '../../lib/staffIdentity';
import { applyBillBatchChanges, findSaltSubstitutes } from '../../lib/medicalInventory.js';
import { matchPackScan } from '../../utils/packScanMatcher.js';
import FullBillScanner from './FullBillScanner';

const SmartPackScannerModal = lazy(() => import('../SmartPackScannerModal'));

const blankBuyer = () => ({ name: '', patientName: '', phone: '', doctorName: '', patientAge: '', patientGender: '', address: '', gstin: '', dlNumber: '', stateName: '' });

const SAMPLE_ITEMS = [
  { ...emptyItem(), description: 'PARACETAMOL 650MG TAB', hsn: '3004', batch: 'PC2381', expiry: '08/27', mrp: 32, qty: 10, rate: 24.5, gstPercent: 12 },
  { ...emptyItem(), description: 'AZITHROMYCIN 500MG', hsn: '3004', batch: 'AZ1190', expiry: '11/26', mrp: 120, qty: 5, free: 1, rate: 86, disPercent: 5, gstPercent: 12 },
  { ...emptyItem(), description: 'ORS SACHET ORANGE', hsn: '2106', batch: 'OR774', expiry: '03/27', mrp: 22, qty: 20, rate: 16, gstPercent: 5 },
];

export default function BillingPOS({ user = {}, userData = {}, editBill = null, onOpenBill = () => {}, onClearEdit = () => {}, showToast = () => {}, bills = [], inventory = [], customers = [], navigate = () => {}, keyboardOpen = false }) {
  const general = userData?.settings?.general || {};
  const invoiceSettings = userData?.settings?.invoice || {};
  const prefix = invoiceSettings.prefix || 'INV';
  const locked = isPlanBlocked(userData);
  const role = user?.role || 'worker';
  const [savedId, setSavedId] = useState(null);
  const [sectionFilter, setSectionFilter] = useState('');
  const { sections, error: sectionsError } = useSections(user?.storeId);
  const sectionInventory = useMemo(() => sectionFilter ? inventory.filter((item) => item.category === sectionFilter) : inventory, [inventory, sectionFilter]);
  const [showMyBills, setShowMyBills] = useState(false);
  const [heldBills, setHeldBills] = useState([]);
  const [showHeldBills, setShowHeldBills] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [substitutes, setSubstitutes] = useState([]);
  const savedBill = bills.find((bill) => bill.id === savedId) || editBill;
  useEffect(() => {
    let active = true;
    import('../../data/masterCatalog/index.js').then(({ loadStarterCatalog }) => loadStarterCatalog(userData?.storeType || 'pharmacy'))
      .then((catalog) => { if (active) setMasterCatalog(Array.isArray(catalog) ? catalog : []); })
      .catch(() => { if (active) setMasterCatalog([]); });
    return () => { active = false; };
  }, [userData?.storeType]);
  const myBills = useMemo(() => bills
    .filter((bill) => bill.createdBy === user?.uid)
    .sort((a, b) => (b.createdAt?.toMillis?.() || b.createdAt?.seconds || 0) - (a.createdAt?.toMillis?.() || a.createdAt?.seconds || 0))
    .slice(0, 10), [bills, user?.uid]);
  const permissions = user?.permissions || {};
  const canWrite = role === 'owner' || (role !== 'accountant' && (!savedId
    ? permissions.canCreateBill !== false
    : permissions.canEditOrDeleteBill === true && (role !== 'worker' || savedBill?.createdBy === user?.uid)));

  const [templateId, setTemplateId] = useState(invoiceSettings.printFormat === '80mm' ? 'thermal80' : invoiceSettings.printFormat === '58mm' ? 'thermal58' : invoiceSettings.defaultTemplate || (userData?.storeType === 'retail' ? 'classic' : 'pharma'));
  const [accent, setAccent] = useState(invoiceSettings.accent || ACCENTS[0]);
  const [taxMode, setTaxMode] = useState('intra');
  const getInvoiceNumber = () => (navigator.onLine
    ? nextInvoiceNumber(bills, prefix)
    : nextOfflineInvoiceNumber(bills, prefix, user?.storeId));
  const [invoice, setInvoice] = useState(() => ({
    invoiceNumber: getInvoiceNumber(),
    date: todayISO(),
    dueDate: '',
    paymentMode: 'Cash',
    docType: 'tax-invoice',
    placeOfSupply: general.stateName || '',
    notes: '',
  }));
  const [buyer, setBuyer] = useState(blankBuyer);
  const [b2bMode, setB2BMode] = useState(false);
  const [storeOverrides, setStoreOverrides] = useState({});
  const [items, setItems] = useState(() => [emptyItem()]);
  const [extraDiscount, setExtraDiscount] = useState('');
  const [additionalCharge, setAdditionalCharge] = useState('');
  const [amountReceived, setAmountReceived] = useState('');
  const [redeemPoints, setRedeemPoints] = useState('');
  const [homeDelivery, setHomeDelivery] = useState(false);
  const [showPaymentDetails, setShowPaymentDetails] = useState(true);
  const [billEvents, setBillEvents] = useState([]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [shareData, setShareData] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [packScannerOpen, setPackScannerOpen] = useState(false);
  const [fullBillScanOpen, setFullBillScanOpen] = useState(false);
  const [scannedPack, setScannedPack] = useState(null);
  const [packDraft, setPackDraft] = useState(null);
  const [masterCatalog, setMasterCatalog] = useState([]);
  const [busy, setBusy] = useState('');
  const [savingSale, setSavingSale] = useState(false);
  const saveInFlightRef = useRef(false);
  const paperRef = useRef(null);
  const numberTouched = useRef(false);

  useEffect(() => {
    const onHardwareBack = (event) => {
      if (previewModalOpen || pickerOpen || shareData || voiceOpen) {
        event.preventDefault();
        setPreviewModalOpen(false);
        setPickerOpen(false);
        setShareData(null);
        setVoiceOpen(false);
      }
    };
    window.addEventListener('mediveu:back', onHardwareBack);
    return () => window.removeEventListener('mediveu:back', onHardwareBack);
  }, [previewModalOpen, pickerOpen, shareData, voiceOpen]);

  useEffect(() => {
    if (!previewModalOpen && !showShortcutHelp) return undefined;
    const releaseScrollLock = lockBodyScroll();
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      setPreviewModalOpen(false);
      setShowShortcutHelp(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [previewModalOpen, showShortcutHelp]);

  useEffect(() => {
    if (!editBill) return;
    setSavedId(editBill.id);
    setTemplateId(editBill.templateName || 'pharma');
    setAccent(editBill.options?.accent || ACCENTS[0]);
    setTaxMode(editBill.options?.taxMode || 'intra');
    setExtraDiscount(editBill.options?.extraDiscount || '');
    setRedeemPoints(editBill.options?.loyaltyPointsRedeemed || '');
    setHomeDelivery(Boolean(editBill.deliveryId));
    setAdditionalCharge(editBill.options?.additionalCharge || '');
    setAmountReceived(editBill.options?.amountReceived || '');
    setShowPaymentDetails(editBill.options?.showPaymentDetails !== false);
    const inv = editBill.invoiceDetails || {};
    setInvoice((prev) => ({ ...prev, ...inv, date: inv.date || inv.invoiceDate || prev.date }));
    const b = editBill.buyerDetails || {};
    setBuyer({ ...blankBuyer(), ...b, stateName: b.stateName || b.state || '' });
    setB2BMode(Boolean(editBill.options?.b2bMode));
    setStoreOverrides(editBill.storeDetails || {});
    setItems(editBill.items?.length ? editBill.items.map((i) => ({ ...emptyItem(), ...i, batch: i.batch || '' })) : [emptyItem()]);
    numberTouched.current = true;
  }, [editBill]);

  useEffect(() => {
    if (!savedId || !user?.storeId) {
      setBillEvents([]);
      return undefined;
    }
    let active = true;
    getDocs(collection(storeDocument(user.storeId, 'bills', savedId), 'events'))
      .then((snapshot) => {
        if (!active) return;
        setBillEvents(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })).sort((a, b) => (b.changedAt?.toMillis?.() || 0) - (a.changedAt?.toMillis?.() || 0)));
      })
      .catch((error) => console.error('Invoice history could not be loaded:', error));
    return () => { active = false; };
  }, [savedId, user?.storeId]);

  useEffect(() => {
    let active = true;
    if (!user?.storeId) { setHeldBills([]); return undefined; }
    import('../../utils/heldBillsDb.js').then(({ listHeldBills }) => listHeldBills(user.storeId)).then((records) => { if (active) setHeldBills(records); }).catch(() => { if (active) setHeldBills([]); });
    return () => { active = false; };
  }, [user?.storeId]);

  useEffect(() => {
    if (savedId || numberTouched.current || !navigator.onLine) return;
    setInvoice((prev) => ({ ...prev, invoiceNumber: nextInvoiceNumber(bills, prefix) }));
  }, [bills, prefix, savedId]);

  const selectedCustomer = useMemo(() => customers.find((entry) => entry.name?.trim().toLowerCase() === String(buyer.name || '').trim().toLowerCase() || (buyer.phone && String(entry.phone || '').replace(/\D/g, '') === String(buyer.phone).replace(/\D/g, ''))), [customers, buyer.name, buyer.phone]);
  const requiresDrugDetails = items.some((line) => {
    const item = inventory.find((entry) => entry.id === line.inventoryId);
    return ['H', 'H1', 'X'].includes(String(line.schedule || item?.schedule || '').toUpperCase().replace('SCHEDULE ', ''));
  });
  const findSubstitutes = () => {
    const lineIndex = [...items.keys()].reverse().find((index) => items[index].inventoryId);
    const line = lineIndex == null ? null : items[lineIndex];
    if (!line) {
      showToast('Add a stock item to the bill first, then find its substitutes.', 'error');
      return;
    }
    const source = inventory.find((entry) => entry.id === line.inventoryId) || line;
    let matches = [];
    try {
      matches = findSaltSubstitutes(source, inventory) || [];
    } catch (error) {
      showToast(error?.message || 'Substitutes could not be searched.', 'error');
      return;
    }
    setSubstitutes(matches.map((item) => ({ ...item, lineIndex })));
    if (!matches.length) showToast('No in-stock medicine with the same salt was found.', 'error');
  };
  const selectSubstitute = (candidate) => {
    const selected = fromInventory(candidate, userData?.storeType !== 'pharmacy');
    setItems((current) => current.map((item, index) => index === candidate.lineIndex ? { ...selected, qty: item.qty, free: item.free, disPercent: item.disPercent } : item));
    setSubstitutes([]);
  };
  const loyaltyConfig = userData?.settings?.loyalty || {};
  const pointsAvailable = Math.max(0, Number(selectedCustomer?.loyaltyPoints || 0) + (savedBill?.customerId === selectedCustomer?.id ? Number(savedBill?.options?.loyaltyPointsRedeemed || 0) : 0));
  const pointsRedeemed = Math.min(pointsAvailable, Math.max(0, Math.floor(toNumber(redeemPoints))));
  const redemptionValue = pointsRedeemed * Math.max(0, Number(loyaltyConfig.rupeesPerPoint ?? 1));
  const totals = useMemo(() => {
    const computed = calcTotals(items, { taxMode, extraDiscount: toNumber(extraDiscount) + redemptionValue });
    const charge = toNumber(additionalCharge);
    const due = Math.max(0, Math.round(computed.grandTotal + charge));
    const received = String(amountReceived).trim() === '' && invoice.paymentMode !== 'Credit'
      ? due
      : Math.min(due, Math.max(0, toNumber(amountReceived)));
    return { ...computed, additionalCharge: charge, amountReceived: received, grandTotal: due, balanceDue: Math.max(0, due - received) };
  }, [items, taxMode, extraDiscount, redemptionValue, additionalCharge, amountReceived, invoice.paymentMode]);
  const template = getTemplate(templateId);
  const packMatches = useMemo(() => scannedPack ? matchPackScan(packDraft || scannedPack, inventory, masterCatalog) : null, [scannedPack, packDraft, inventory, masterCatalog]);

  const editInvoiceDocument = (section, key, value) => {
    if (section === 'invoice') {
      if (key === 'invoiceNumber') numberTouched.current = true;
      if (key === 'taxMode') { changeTaxMode(value); return; }
      setInvoice((current) => ({ ...current, [key]: value }));
    } else if (section === 'buyer') {
      setBuyer((current) => ({ ...current, [key]: value }));
    } else if (section === 'store') {
      setStoreOverrides((current) => ({ ...current, [key]: value }));
    } else if (section === 'options') {
      if (key === 'extraDiscount') setExtraDiscount(value);
      if (key === 'additionalCharge') setAdditionalCharge(value);
      if (key === 'amountReceived') setAmountReceived(value);
    } else if (section === 'item') {
      setItems((current) => current.map((item, index) => {
        if (index !== key.index) return item;
        if (key.field === 'disPercent') return { ...item, disPercent: Math.min(100, Math.max(0, toNumber(value))) || '' };
        if (key.field === 'gstPercent') return { ...item, gstPercent: value === '' ? '' : normalizeGstRate(value) };
        if (key.field === 'rate' && item.packType !== 'Loose Tablets') return { ...item, rate: value, packRate: value };
        if (key.field === 'packType') {
          const packRate = toNumber(item.packRate) || toNumber(item.rate);
          if (value === 'Loose Tablets') {
            const size = toNumber(item.packSize);
            return { ...item, packType: value, packRate, rate: size > 0 ? Math.round((packRate / size) * 100) / 100 : '' };
          }
          return { ...item, packType: value, packRate: '', rate: packRate || item.rate };
        }
        if (item.packType === 'Loose Tablets' && ['packSize', 'packRate'].includes(key.field)) {
          const packSize = key.field === 'packSize' ? value : item.packSize;
          const packRate = key.field === 'packRate' ? value : item.packRate;
          const size = toNumber(packSize);
          return { ...item, [key.field]: value, rate: size > 0 ? Math.round((toNumber(packRate) / size) * 100) / 100 : '' };
        }
        return { ...item, [key.field]: value };
      }));
    }
  };

  const pickStockForRow = useCallback((index, stockItem) => {
    const selected = fromInventory(stockItem, userData?.storeType !== 'pharmacy');
    setItems((current) => current.map((item, rowIndex) => rowIndex === index
      ? { ...selected, qty: toNumber(item.qty) || 1, free: item.free || '', disPercent: item.disPercent || '' }
      : item));
  }, [userData?.storeType]);

  const addSearchItemToBill = useCallback((stockItem) => {
    const selected = fromInventory(stockItem, userData?.storeType !== 'pharmacy');
    setItems((current) => {
      const existingIndex = current.findIndex((item) => item.inventoryId === stockItem.id);
      if (existingIndex >= 0) return current.map((item, index) => index === existingIndex ? { ...item, qty: toNumber(item.qty) + 1 } : item);
      const blankIndex = current.findIndex((item) => !String(item.description || '').trim() && !toNumber(item.rate));
      if (blankIndex >= 0) return current.map((item, index) => index === blankIndex ? { ...selected, qty: 1 } : item);
      return [...current, { ...selected, qty: 1 }];
    });
  }, [userData?.storeType]);

  const applyFullBillScan = (scan) => {
    if (!scan || !Array.isArray(scan.items)) {
      showToast?.('The scanned bill had no readable items.', 'error');
      return;
    }
    const scannedItems = scan.items.filter(Boolean).map((entry) => {
      entry = { ...entry, name: String(entry.name || '') };
      const match = inventory.find((product) => String(product.name || '').trim().toLowerCase() === entry.name.trim().toLowerCase());
      return {
        ...(match ? fromInventory(match, userData?.storeType !== 'pharmacy') : emptyItem()),
        description: entry.name,
        packType: entry.pack || (match ? fromInventory(match, userData?.storeType !== 'pharmacy').packType : 'Unit'),
        batch: entry.batchNo,
        expiry: entry.expiryDate,
        qty: Math.max(0, Number(entry.qty) || 0),
        rate: Math.max(0, Number(entry.rate) || 0),
        mrp: Math.max(0, Number(entry.mrp) || 0),
        gstPercent: Math.min(100, Math.max(0, Number(entry.gstPercent) || 0)),
      };
    }).filter((item) => item.description);
    setItems(scannedItems.length ? scannedItems : [emptyItem()]);
    setBuyer((current) => ({
      ...current,
      name: scan.partyName || current.name,
      phone: scan.partyPhone || current.phone,
      gstin: scan.partyGstin || current.gstin,
      address: scan.partyAddress || current.address,
      businessName: scan.partyName || current.businessName,
    }));
    if (scan.invoiceDate) setInvoice((current) => ({ ...current, date: scan.invoiceDate }));
    if (scan.partyGstin) setB2BMode(true);
    setSavedId(null);
    onClearEdit?.();
    setFullBillScanOpen(false);
    showToast?.(`${scannedItems.length} scanned item${scannedItems.length === 1 ? '' : 's'} added. Review stock, rates, and tax before saving.`);
  };

  const addBarcodeToInvoice = useCallback((rawValue) => {
    const code = String(rawValue || '').trim();
    const stockItem = inventory.find((entry) => String(entry.barcode || '').trim().toLowerCase() === code.toLowerCase());
    if (!stockItem) {
      const manual = { ...emptyItem(), description: code };
      setItems((current) => [...current.filter((item) => item.description || toNumber(item.rate)), manual]);
      showToast(`No stock match for barcode ${code}. Added it as a manual line; enter a rate.`, 'error');
      return;
    }
    const selected = fromInventory(stockItem, userData?.storeType !== 'pharmacy');
    setItems((current) => {
      const existing = current.findIndex((item) => item.inventoryId === stockItem.id);
      if (existing >= 0) return current.map((item, index) => index === existing ? { ...item, qty: toNumber(item.qty) + 1 } : item);
      const blank = current.findIndex((item) => !String(item.description || '').trim() && !toNumber(item.rate));
      if (blank >= 0) return current.map((item, index) => index === blank ? selected : item);
      return [...current, selected];
    });
    showToast(`${stockItem.name} added from stock`);
  }, [inventory, showToast, userData?.storeType]);

  const applyScannedPackToBill = (scan, sourceItem, quantity = 1) => {
    const selected = { ...fromInventory(sourceItem, userData?.storeType !== 'pharmacy'), qty: quantity };
    if (scan.mrp != null) selected.mrp = scan.mrp;
    if (scan.batchNo) selected.batch = scan.batchNo;
    if (scan.expiryDate) selected.expiry = scan.expiryDate.slice(0, 7);
    setItems((current) => {
      const existingIndex = sourceItem?.id ? current.findIndex((item) => item.inventoryId === sourceItem.id) : -1;
      if (existingIndex >= 0) return current.map((item, index) => index === existingIndex ? { ...item, ...selected, qty: toNumber(item.qty) + quantity } : item);
      const blankIndex = current.findIndex((item) => !String(item.description || '').trim() && !toNumber(item.rate));
      return blankIndex >= 0 ? current.map((item, index) => index === blankIndex ? selected : item) : [...current, selected];
    });
    setScannedPack(null); setPackDraft(null);
    showToast?.(`${sourceItem?.name || scan.name || 'Pack item'} added to bill.`);
  };

  const addQuickPackToBill = () => {
    if (!packDraft) return;
    const qty = Math.max(1, Math.min(9999, Math.floor(Number(packDraft.qty) || 1)));
    const line = { ...emptyItem(), description: String(packDraft.name || 'Scanned item').trim(), salt: packDraft.saltComposition || '', packSize: packDraft.packSize || '', mrp: packDraft.mrp ?? '', rate: packDraft.mrp ?? '', batch: packDraft.batchNo || '', expiry: packDraft.expiryDate ? packDraft.expiryDate.slice(0, 7) : '', qty };
    setItems((current) => {
      const blankIndex = current.findIndex((item) => !String(item.description || '').trim() && !toNumber(item.rate));
      return blankIndex >= 0 ? current.map((item, index) => index === blankIndex ? line : item) : [...current, line];
    });
    setScannedPack(null); setPackDraft(null);
    showToast?.('Scanned item added as a quick bill line.');
  };

  const savePackItemAndBill = async () => {
    if (!packDraft) return;
    if (!String(packDraft.name || '').trim()) { showToast?.('Enter the item name before saving it to inventory.', 'error'); return; }
    if (!user?.storeId) { showToast?.('Select a store before saving this item.', 'error'); return; }
    if (!canWrite) { showToast?.('Your role cannot add inventory items.', 'error'); return; }
    if (saveInFlightRef.current) return;
    const qty = Math.max(1, Math.min(9999, Math.floor(Number(packDraft.qty) || 1)));
    const mrp = Number.isFinite(Number(packDraft.mrp)) ? Number(packDraft.mrp) : 0;
    const itemRef = doc(storeCollection(user.storeId, 'inventory'));
    const inventoryItem = {
      name: String(packDraft.name).trim(), barcode: '', sku: '', category: '', unit: userData?.storeType === 'pharmacy' ? 'strip' : 'piece',
      manufacturer: '', packSize: packDraft.packSize || '', unitsPerPack: 0, composition: packDraft.saltComposition || '',
      batchNo: packDraft.batchNo || '', expiryDate: packDraft.expiryDate || '', qty, minStock: 10,
      batches: packDraft.batchNo ? [{ batchNo: packDraft.batchNo, expiryDate: packDraft.expiryDate || '', qty, mrp, purchasePrice: mrp }] : [],
      rate: mrp, sellingPrice: mrp, mrp, gstPercent: 12, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    };
    try {
      const batch = writeBatch(db);
      batch.set(itemRef, inventoryItem);
      await batch.commit();
      applyScannedPackToBill(packDraft, { ...inventoryItem, id: itemRef.id }, qty);
      showToast?.('Item saved to inventory and added to the bill.');
    } catch (error) {
      showToast?.(error?.message || 'The scanned item could not be saved.', 'error');
    }
  };

  const docData = useMemo(() => ({
    store: { ...general, ...storeOverrides },
    buyer: { ...buyer, _medical: userData?.storeType === 'pharmacy' },
    invoice,
    items: (taxMode === 'none' ? items.map((item) => ({ ...item, gstPercent: 0 })) : items).map((item, index) => ({ ...item, _medical: userData?.storeType === 'pharmacy', _inventory: inventory, _onEdit: canWrite ? (field, value) => editInvoiceDocument('item', { index, field }, value) : undefined, _onPick: canWrite ? (stockItem) => pickStockForRow(index, stockItem) : undefined, _onBarcodeScan: canWrite ? addBarcodeToInvoice : undefined, _onAddItem: canWrite ? () => setItems((current) => [...current, emptyItem()]) : undefined, _onRemove: canWrite ? () => setItems((current) => current.length > 1 ? current.filter((_, currentIndex) => currentIndex !== index) : [emptyItem()]) : undefined })),
    onAddItem: canWrite ? () => setItems((current) => [...current, emptyItem()]) : undefined,
    totals,
    options: { accent, taxMode, extraDiscount: toNumber(extraDiscount), additionalCharge: toNumber(additionalCharge), amountReceived: totals.amountReceived, showPaymentDetails, b2bMode },
    onEdit: canWrite ? editInvoiceDocument : undefined,
  }), [general, storeOverrides, buyer, invoice, items, totals, accent, taxMode, extraDiscount, additionalCharge, amountReceived, showPaymentDetails, b2bMode, canWrite, inventory, userData?.storeType, pickStockForRow, addBarcodeToInvoice]);

  const sampleDoc = useMemo(() => ({
    store: { storeName: general.storeName || 'Your Medical Store', address: general.address || 'Main Market, City', phone: general.phone || '98XXXXXX10', gstin: general.gstin || '07ABCDE1234F1Z5', dlNumber: general.dlNumber || '20B/21B-1234' },
    buyer: { name: 'Sharma Medicos', address: 'Sector 12, City', phone: '98XXXXXX22', doctorName: 'Dr. Sharma', patientAge: '42', patientGender: 'Female', gstin: '07PQRSX5678L1Z2' },
    invoice: { invoiceNumber: `${prefix}-0001`, date: todayISO(), paymentMode: 'UPI', docType: 'tax-invoice' },
    items: SAMPLE_ITEMS,
    totals: calcTotals(SAMPLE_ITEMS),
    options: { accent, taxMode: 'intra' },
  }), [general, prefix, accent]);

  const changeTemplate = (id) => {
    setTemplateId(id);
  };
  const changeTaxMode = (mode) => {
    setTaxMode(mode);
    setInvoice((current) => ({
      ...current,
      docType: mode === 'none' && current.docType === 'tax-invoice' ? 'bill-of-supply' : mode !== 'none' && current.docType === 'bill-of-supply' ? 'tax-invoice' : current.docType,
    }));
  };

  const pickCustomer = (name) => {
    const match = customers.find((c) => c.name?.trim().toLowerCase() === String(name || '').trim().toLowerCase());
    if (match) {
      setBuyer({ ...blankBuyer(), name: match.name, phone: match.phone || '', doctorName: match.doctorName || '', patientAge: match.patientAge || '', patientGender: match.patientGender || '', address: match.address || '', gstin: match.gstin || '', dlNumber: match.dlNumber || '', stateName: match.stateName || '' });
    }
  };

  const applyVoiceDraft = ({ buyerName, matchedItems = [] } = {}) => {
    if (buyerName) {
      const match = customers.find((c) => c.name?.toLowerCase() === buyerName.toLowerCase());
      setBuyer(match ? { ...blankBuyer(), ...match, name: match.name } : (current) => ({ ...current, name: buyerName }));
    }
    const preparedItems = matchedItems.map(({ item, quantity }) => ({
      ...emptyItem(),
      inventoryId: item.id,
      description: item.name || '',
      salt: item.salt || item.composition || '',
      manufacturer: item.manufacturer || item.company || '',
      hsn: item.hsn || '',
      batch: item.batchNo && item.batchNo !== 'N/A' ? item.batchNo : '',
      expiry: item.expiryDate ? String(item.expiryDate).slice(0, 7) : '',
      packType: item.packType || 'Strip',
      packSize: item.packSize || '',
      packRate: item.packRate || item.rate || '',
      mrp: item.mrp || '',
      rate: item.rate || '',
      gstPercent: item.gstPercent ?? 12,
      qty: quantity,
    }));
    setItems((current) => {
      const next = [...current.filter((item) => item.description || toNumber(item.rate))];
      preparedItems.forEach((prepared) => {
        const existingIndex = next.findIndex((item) => item.inventoryId && item.inventoryId === prepared.inventoryId);
        if (existingIndex >= 0) next[existingIndex] = { ...next[existingIndex], ...prepared };
        else next.push(prepared);
      });
      return next;
    });
  };

  const resetBill = useCallback(() => {
    setSavedId(null);
    numberTouched.current = false;
    setBuyer(blankBuyer());
    setB2BMode(false);
    setStoreOverrides({});
    setItems([emptyItem()]);
    setExtraDiscount('');
    setRedeemPoints('');
    setHomeDelivery(false);
    setAdditionalCharge('');
    setAmountReceived('');
    setShowPaymentDetails(true);
    setInvoice((prev) => ({
      ...prev,
      invoiceNumber: navigator.onLine
        ? nextInvoiceNumber(bills, prefix)
        : nextOfflineInvoiceNumber(bills, prefix, user?.storeId),
      date: todayISO(),
      dueDate: '',
      notes: '',
    }));
    onClearEdit?.();
  }, [bills, prefix, onClearEdit, user?.storeId]);

  const fail = (err) => {
    console.error('Invoice write failed:', err);
    showToast(err?.message || 'Invoice could not be saved. Check your connection and store permissions, then retry.', 'error');
  };

  const validateDiscountLimit = () => {
    if (role === 'owner') return true;
    const maxDiscount = Number.isFinite(Number(permissions.maxDiscountPercent))
      ? Number(permissions.maxDiscountPercent)
      : role === 'manager' ? 10 : 5;
    const lineLimitExceeded = items.some((item) => toNumber(item.disPercent) > maxDiscount);
    const extraDiscountPercent = totals.gross > 0 ? (toNumber(extraDiscount) / totals.gross) * 100 : 0;
    const combinedDiscountPercent = totals.gross > 0 ? ((totals.discount + toNumber(extraDiscount)) / totals.gross) * 100 : 0;
    if (lineLimitExceeded || extraDiscountPercent > maxDiscount || combinedDiscountPercent > maxDiscount) {
      showToast(`Discount exceeds your ${maxDiscount}% limit. Ask the store owner to change your permissions.`, 'error');
      return false;
    }
    return true;
  };

  const saveInvoice = useCallback(async () => {
    if (!user || locked) return null;
    if (!user.storeId) {
      showToast('Select a store before saving this invoice.', 'error');
      return null;
    }
    if (!validateDiscountLimit()) return null;
    if (!canWrite) {
      showToast('This role can view invoices but cannot edit this saved bill.', 'error');
      return null;
    }
    let validItems;
    try {
      validItems = validateLines(items, extraDiscount);
    } catch (error) {
      showToast(error.message || 'Check invoice item details before saving.', 'error');
      return null;
    }
    if (bills.some((bill) => bill.id !== savedId && bill.invoiceDetails?.invoiceNumber === invoice.invoiceNumber)) {
      showToast(`Invoice no. ${invoice.invoiceNumber} already exists`, 'error');
      return null;
    }

    const uid = user.uid;
    const existing = savedId ? bills.find((bill) => bill.id === savedId) : null;
    const billRef = savedId
      ? storeDocument(user.storeId, 'bills', savedId)
      : doc(storeCollection(user.storeId, 'bills'));
    const offlineId = !navigator.onLine ? (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`) : '';
    const buyerName = String(buyer.name || '').trim();
    if (homeDelivery && (!String(buyer.address || '').trim() || String(buyer.phone || '').replace(/\D/g, '').length < 10)) {
      showToast('Home delivery needs a customer address and mobile number.', 'error');
      return null;
    }
    const canManageKhata = role === 'owner' || permissions.canManageKhata === true;
    const normalizedPhone = String(buyer.phone || '').replace(/\D/g, '');
    const customer = canManageKhata && buyerName && buyerName.toLowerCase() !== 'cash'
      ? customers.find((entry) => entry.name?.trim().toLowerCase() === buyerName.toLowerCase()
        || (normalizedPhone && String(entry.phone || '').replace(/\D/g, '') === normalizedPhone))
      : null;
    let customerId = customer?.id || '';
    const batch = writeBatch(db);

    if (canManageKhata && buyerName && buyerName.toLowerCase() !== 'cash' && !customerId) {
      const customerRef = doc(storeCollection(user.storeId, 'customers'));
      customerId = customerRef.id;
      batch.set(customerRef, { ...buyer, name: buyerName, loyaltyPoints: 0, createdAt: serverTimestamp() });
    }

    const isCredit = invoice.paymentMode === 'Credit';
    const paidAmount = totals.amountReceived;
    const oldRedeemed = Number(existing?.options?.loyaltyPointsRedeemed || 0);
    const loyaltyEarned = totals.balanceDue <= 0 && totals.grandTotal > 0 && !['estimate', 'proforma', 'delivery-challan'].includes(invoice.docType)
      ? calculateLoyaltyPoints(paidAmount, Number(loyaltyConfig.pointsPerHundred ?? 1)) : 0;
    const shouldPostLedger = Boolean(canManageKhata && customerId && !['estimate', 'proforma', 'delivery-challan'].includes(invoice.docType));
    let ledgerTxnId = existing?.ledgerTxnId || '';
    let paymentTxnId = existing?.paymentTxnId || '';
    const billPayload = {
      invoiceDetails: invoice,
      buyerDetails: normalizeBuyerDetails(buyer),
      storeDetails: { ...general, ...storeOverrides },
      customerId,
      items: validItems.map((item) => ({ ...item, disPercent: toNumber(item.disPercent) })),
      totals,
      templateName: templateId,
      options: { accent, taxMode, extraDiscount: toNumber(extraDiscount), additionalCharge: toNumber(additionalCharge), amountReceived: totals.amountReceived, showPaymentDetails, b2bMode },
      paymentStatus: isCredit || totals.balanceDue > 0 ? 'Unpaid' : 'Paid',
      status: 'final',
      ...(offlineId ? { offlineId } : {}),
      createdBy: existing?.createdBy || uid,
      createdByUid: existing?.createdByUid || uid,
      createdByName: isFirebaseUid(existing?.createdByName) ? '' : (existing?.createdByName || user.displayName || user.email?.split('@')[0] || 'Store staff'),
      createdByEmail: existing?.createdByEmail || (!existing || existing.createdByUid === uid || existing.createdBy === uid ? user.email || '' : ''),
      createdByRole: existing?.createdByRole || (!existing || existing.createdByUid === uid || existing.createdBy === uid ? role : ''),
      lastEditedBy: uid,
      lastEditedByUid: uid,
      lastEditedByName: user.displayName || user.email?.split('@')[0] || 'Store staff',
      lastEditedByEmail: user.email || '',
      lastEditedByRole: role,
      updatedAt: serverTimestamp(),
    };

    if (shouldPostLedger) {
      const debitRef = ledgerTxnId
        ? storeDocument(user.storeId, 'transactions', ledgerTxnId)
        : doc(storeCollection(user.storeId, 'transactions'));
      ledgerTxnId = debitRef.id;
      batch.set(debitRef, {
        customerId,
        customerName: buyerName,
        type: 'DEBIT',
        amount: totals.grandTotal,
        description: `${documentLabel(invoice.docType)} ${invoice.invoiceNumber}`,
        billId: billRef.id,
        date: new Date().toISOString(),
        timestamp: serverTimestamp(),
      }, { merge: true });

      if (paidAmount > 0) {
        const paymentRef = paymentTxnId
          ? storeDocument(user.storeId, 'transactions', paymentTxnId)
          : doc(storeCollection(user.storeId, 'transactions'));
        paymentTxnId = paymentRef.id;
        batch.set(paymentRef, {
          customerId,
          customerName: buyerName,
          type: 'CREDIT',
          amount: paidAmount,
          description: `Payment received (${invoice.paymentMode}) - ${invoice.invoiceNumber}`,
          billId: billRef.id,
          date: new Date().toISOString(),
          timestamp: serverTimestamp(),
        }, { merge: true });
      } else if (paymentTxnId) {
        batch.update(storeDocument(user.storeId, 'transactions', paymentTxnId), { amount: 0, customerId, customerName: buyerName });
      }
    }

    const oldEarned = Number(existing?.loyaltyPointsEarned || 0);
    const oldCustomerId = existing?.customerId || '';
    if (oldCustomerId && oldCustomerId === customerId) {
      const delta = loyaltyEarned - pointsRedeemed - oldEarned + oldRedeemed;
      if (delta) batch.set(storeDocument(user.storeId, 'customers', customerId), { loyaltyPoints: increment(delta) }, { merge: true });
    } else {
      if (oldCustomerId) batch.set(storeDocument(user.storeId, 'customers', oldCustomerId), { loyaltyPoints: increment(oldRedeemed - oldEarned) }, { merge: true });
      if (customerId && (loyaltyEarned || pointsRedeemed)) batch.set(storeDocument(user.storeId, 'customers', customerId), { loyaltyPoints: increment(loyaltyEarned - pointsRedeemed) }, { merge: true });
    }
  billPayload.loyaltyPointsEarned = loyaltyEarned;
  billPayload.options = { ...billPayload.options, loyaltyPointsRedeemed: pointsRedeemed };
  if (homeDelivery) {
    const deliveryRef = existing?.deliveryId ? storeDocument(user.storeId, 'deliveries', existing.deliveryId) : doc(storeCollection(user.storeId, 'deliveries'));
    billPayload.deliveryId = deliveryRef.id;
    batch.set(deliveryRef, { source: 'bill', billId: billRef.id, customerName: buyerName || 'Customer', customerPhone: String(buyer.phone || '').trim(), address: String(buyer.address || '').trim(), amount: totals.grandTotal, paymentMode: invoice.paymentMode === 'UPI' ? 'UPI' : 'Cash', updatedAt: serverTimestamp(), ...(!existing?.deliveryId ? { status: 'Pending', createdAt: serverTimestamp() } : {}) }, { merge: true });
  }
  if (!existing) billPayload.createdAt = serverTimestamp();
  billPayload.ledgerTxnId = ledgerTxnId;
  billPayload.paymentTxnId = paymentTxnId;
    for (const [id, delta] of stockChanges(existing, billPayload, inventory)) {
      const stockItem = inventory.find((entry) => entry.id === id);
      if (!stockItem) {
        showToast('A linked stock item is no longer available. Refresh inventory and retry.', 'error');
        return null;
      }
      if (navigator.onLine && Number(stockItem.qty || 0) + delta < 0) {
        showToast(`Insufficient stock: ${stockItem.name || id}`, 'error');
        return null;
      }
      const batchState = stockItem.batches?.length
        ? applyBillBatchChanges(stockItem.batches, existing?.items || [], billPayload.items, id)
        : null;
      if (batchState) billPayload.items = billPayload.items.map((line) => {
        const allocation = batchState.allocations.find((entry) => entry.lineId === line.id);
        return allocation ? { ...line, batchAllocations: allocation.items } : line;
      });
      batch.update(storeDocument(user.storeId, 'inventory', id), { qty: increment(delta), ...(batchState ? { batches: batchState.batches } : {}) });
    }
    batch.set(billRef, billPayload, { merge: Boolean(existing) });

    const action = !existing ? 'created' : existing.status === 'draft' ? 'draft_finalized' : 'updated';
    batch.set(doc(collection(billRef, 'events')), {
      action,
      actorUid: uid,
      actorEmail: user.email || '',
      actorRole: role,
      invoiceNumber: invoice.invoiceNumber,
      changedAt: serverTimestamp(),
    });

    if (saveInFlightRef.current) return null;
    saveInFlightRef.current = true;
    setSavingSale(true);
    try {
      if (!navigator.onLine) {
        const { enqueueOfflineBill } = await import('../../utils/offlineBillingQueue.js');
        await enqueueOfflineBill(user.storeId, { offlineId, billId: billRef.id, invoiceNumber: invoice.invoiceNumber });
        window.dispatchEvent(new Event('mediveu:offline-queue-changed'));
        batch.commit().catch((error) => console.warn('Firestore offline write remains queued for retry:', error?.code || error?.message));
      } else {
        await batch.commit();
      }
    } catch (error) {
      fail(error);
      return null;
    } finally {
      saveInFlightRef.current = false;
      setSavingSale(false);
    }
    setSavedId(billRef.id);
    if (!navigator.onLine) {
      resetBill();
      showToast('Bill saved offline — will sync automatically when online');
    } else {
      showToast(existing ? 'Invoice updated' : 'Invoice saved');
    }
    return billRef.id;
  }, [user, role, locked, canWrite, items, bills, savedId, invoice, buyer, customers, totals, templateId, accent, taxMode, extraDiscount, inventory, showToast, resetBill, validateDiscountLimit, general, storeOverrides, showPaymentDetails, b2bMode, pointsRedeemed, loyaltyConfig, homeDelivery]);

  const handleSave = useCallback(async () => {
    try {
      return await saveInvoice();
    } catch (error) {
      fail(error);
      return null;
    }
  }, [saveInvoice]);

  const handleSaveDraft = async () => {
    try {
      await saveDraft();
    } catch (error) {
      fail(error);
    }
  };

  const saveDraft = async () => {
    if (!user || locked) return;
    if (!canWrite) {
      showToast('This role cannot save drafts.', 'error');
      return;
    }
    if (!user.storeId) {
      showToast('Select a store before saving this draft.', 'error');
      return;
    }
    if (!validateDiscountLimit()) return;
    let validItems;
    try {
      validItems = validateLines(items, extraDiscount);
    } catch (error) {
      showToast(error.message || 'Check invoice item details before saving the draft.', 'error');
      return;
    }
    if (bills.some((bill) => bill.id !== savedId && bill.invoiceDetails?.invoiceNumber === invoice.invoiceNumber)) {
      showToast(`Invoice no. ${invoice.invoiceNumber} already exists`, 'error');
      return;
    }

    const billRef = savedId ? storeDocument(user.storeId, 'bills', savedId) : doc(storeCollection(user.storeId, 'bills'));
    const eventRef = doc(collection(billRef, 'events'));
    const buyerName = String(buyer.name || '').trim();
    const customerId = customers.find((customer) => customer.name?.toLowerCase() === buyerName.toLowerCase())?.id || '';
    const draftData = {
      invoiceDetails: invoice,
      buyerDetails: normalizeBuyerDetails(buyer),
      storeDetails: { ...general, ...storeOverrides },
      customerId,
      items: validItems.map((item) => ({ ...item, disPercent: toNumber(item.disPercent) })),
      totals,
      templateName: templateId,
      options: { accent, taxMode, extraDiscount: toNumber(extraDiscount), additionalCharge: toNumber(additionalCharge), amountReceived: totals.amountReceived, showPaymentDetails, b2bMode },
      paymentStatus: invoice.paymentMode === 'Credit' || totals.balanceDue > 0 ? 'Unpaid' : 'Paid',
      status: 'draft',
      createdBy: savedBill?.createdBy || user.uid,
      createdByUid: savedBill?.createdByUid || user.uid,
      createdByName: isFirebaseUid(savedBill?.createdByName) ? '' : (savedBill?.createdByName || user.displayName || user.email?.split('@')[0] || 'Store staff'),
      createdByEmail: savedBill?.createdByEmail || (!savedBill || savedBill.createdByUid === user.uid || savedBill.createdBy === user.uid ? user.email || '' : ''),
      createdByRole: savedBill?.createdByRole || (!savedBill || savedBill.createdByUid === user.uid || savedBill.createdBy === user.uid ? role : ''),
      lastEditedBy: user.uid,
      lastEditedByUid: user.uid,
      lastEditedByName: user.displayName || user.email?.split('@')[0] || 'Store staff',
      lastEditedByEmail: user.email || '',
      lastEditedByRole: role,
      updatedAt: serverTimestamp(),
    };
    if (!savedId) draftData.createdAt = serverTimestamp();

    try {
      const batch = writeBatch(db);
      batch.set(billRef, draftData, { merge: true });
      batch.set(eventRef, {
        action: savedId ? 'draft_updated' : 'draft_saved',
        actorUid: user.uid,
        actorEmail: user.email || '',
        actorRole: role,
        invoiceNumber: invoice.invoiceNumber,
        changedAt: serverTimestamp(),
      });
      if (saveInFlightRef.current) return;
      saveInFlightRef.current = true;
      setSavingSale(true);
      try {
        await batch.commit();
      } finally {
        saveInFlightRef.current = false;
        setSavingSale(false);
      }
      setSavedId(billRef.id);
      showToast('Draft saved. Stock and ledgers were not changed.');
    } catch (error) {
      fail(error);
    }
  };

  const fileName = `${invoice.invoiceNumber}-${(buyer.name || 'cash').replace(/\W+/g, '_')}`;

  const handlePrint = useCallback(() => {
    requestAnimationFrame(() => {
      try {
        const result = printInvoice(template.paper);
        if (result && typeof result.catch === 'function') result.catch((error) => showToast(error?.message || 'Printing failed. Try PDF instead.', 'error'));
      } catch (error) {
        showToast(error?.message || 'Printing failed. Try PDF instead.', 'error');
      }
    });
  }, [template.paper, showToast]);

  const handleDirectPrint = async () => {
    try {
      const { buildEscPosReceipt, rawBtIntent, printWithWebBluetooth } = await import('../../utils/escPosPrinter.js');
      const width = invoiceSettings.printFormat === '80mm' || template.paper === '80mm' ? 80 : 58;
      const bytes = buildEscPosReceipt({ store: { ...general, upiId: general.upiId }, invoice, items, totals, width });
      const mode = invoiceSettings.printerMode || 'standard';
      if (mode === 'standard') return handlePrint();
      if (mode === 'rawbt') {
        if (Capacitor.getPlatform() !== 'android') throw new Error('RawBT direct printing is available in the Android app.');
        window.location.href = rawBtIntent(bytes);
        return;
      }
      await printWithWebBluetooth(bytes);
      showToast('Receipt sent to the Bluetooth printer.');
    } catch (error) { showToast(error.message || 'Direct printing is unavailable. Use the thermal print fallback.', 'error'); }
  };

  const handlePdf = async () => {
    if (!paperRef.current) { showToast('Invoice preview is not ready yet. Try again in a moment.', 'error'); return; }
    setBusy('pdf');
    try {
      await downloadPdf(paperRef.current, fileName);
    } catch (e) {
      console.error(e);
      showToast(e?.message ? `Could not generate PDF: ${e.message}` : 'Could not generate PDF', 'error');
    } finally {
      setBusy('');
    }
  };

  const handleShare = async () => {
    if (!paperRef.current) { showToast('Invoice preview is not ready yet. Try again in a moment.', 'error'); return; }
    if (busy === 'share') return;
    setBusy('share');
    const lines = items.filter((item) => item.description && toNumber(item.qty) > 0);
    const savings = lines.reduce((sum, item) => sum + Math.max(0, toNumber(item.mrp) - toNumber(item.rate)) * toNumber(item.qty), 0);
    const textLines = [
      `*${documentLabel(invoice.docType).toUpperCase()}*`,
      `*${general.storeName || 'Our store'}*`,
      `Bill: ${invoice.invoiceNumber}  |  Date: ${invoice.date}`,
      buyer.name && `Customer: ${buyer.name}`,
      buyer.phone && `Phone: ${buyer.phone}`,
      '',
      ...lines.map((item, index) => `${index + 1}. ${item.description} × ${item.qty}${item.free ? ` (+${item.free} free)` : ''} — ${formatMoney(taxMode === 'none' ? calcLine({ ...item, gstPercent: 0 }).total : calcLine(item).total)}${item.batch || item.expiry ? `\n   ${[item.batch && `Batch ${item.batch}`, item.expiry && `Exp ${item.expiry}`].filter(Boolean).join(' · ')}` : ''}`),
      '',
      ...(invoice.docType === 'tax-invoice' || totals.gstTotal > 0 ? [`Taxable: ${formatMoney(totals.taxableValue)}`, ...(taxMode === 'inter' ? [`IGST: ${formatMoney(totals.igst)}`] : [`CGST: ${formatMoney(totals.cgst)}`, `SGST: ${formatMoney(totals.sgst)}`])] : []),
      toNumber(extraDiscount) > 0 && `Discount: −${formatMoney(extraDiscount)}`,
      totals.additionalCharge > 0 && `Delivery / Packing Charges: ${formatMoney(totals.additionalCharge)}`,
      `*GRAND TOTAL: ${formatMoney(totals.grandTotal)}*`,
      toNumber(amountReceived) > 0 && `Amount Received: ${formatMoney(amountReceived)}`,
      toNumber(amountReceived) > 0 && `Balance Due (Udhaar): ${formatMoney(totals.balanceDue)}`,
      ['kirana', 'compact'].includes(templateId) && savings > 0 && `You saved vs MRP: ${formatMoney(savings)}`,
      invoice.paymentMode && `Payment: ${invoice.paymentMode}`,
      '',
      'Thank you for your business!',
    ].filter((line) => line !== false && line !== null && line !== undefined);
    const text = textLines.join('\n');
    try {
      await shareInvoice(paperRef.current, fileName, { text, onFallback: setShareData });
    } catch (error) {
      if (error?.name !== 'AbortError') showToast(error.message || 'Could not share invoice.', 'error');
    } finally { setBusy(''); }
  };

  const refreshHeldBills = async () => {
    const { listHeldBills } = await import('../../utils/heldBillsDb.js');
    setHeldBills(await listHeldBills(user.storeId));
  };
  const holdCurrentBill = async () => {
    if (!user?.storeId || savedId) { showToast('Save or finish the current invoice before parking another bill.', 'error'); return; }
    const lines = items.filter((item) => item.description?.trim() || toNumber(item.rate));
    if (!lines.length) { showToast('Add an item before holding this bill.', 'error'); return; }
    try {
      const { holdBill } = await import('../../utils/heldBillsDb.js');
      await holdBill(user.storeId, { buyer, invoice, items: lines, extraDiscount, additionalCharge, amountReceived, redeemPoints, homeDelivery, templateId, accent, taxMode, showPaymentDetails, b2bMode });
      await refreshHeldBills();
      resetBill();
      showToast('Bill parked on this device.');
    } catch (error) { showToast(error.message || 'The bill could not be held on this device.', 'error'); }
  };
  const resumeHeldBill = async (held) => {
    if (!held || !user?.storeId) { showToast('Select a store before resuming a held bill.', 'error'); return; }
    setSavedId(null);
    setBuyer({ ...blankBuyer(), ...held.buyer });
    setInvoice((current) => ({ ...current, ...held.invoice }));
    setItems(held.items?.length ? held.items : [emptyItem()]);
    setExtraDiscount(held.extraDiscount || '');
    setAdditionalCharge(held.additionalCharge || '');
    setAmountReceived(held.amountReceived || '');
    setRedeemPoints(held.redeemPoints || '');
    setHomeDelivery(Boolean(held.homeDelivery));
    setTemplateId(held.templateId || templateId);
    setAccent(held.accent || accent);
    setTaxMode(held.taxMode || 'intra');
    setShowPaymentDetails(held.showPaymentDetails !== false);
    setB2BMode(Boolean(held.b2bMode));
    try {
      const { removeHeldBill } = await import('../../utils/heldBillsDb.js');
      await removeHeldBill(user.storeId, held.id);
      await refreshHeldBills();
      setShowHeldBills(false);
      showToast('Held bill resumed.');
    } catch (error) {
      setShowHeldBills(false);
      showToast(error?.message || 'Held bill resumed, but the parked copy could not be cleared from this device.', 'error');
    }
  };
  const discardHeldBill = async (held) => {
    try {
      const { removeHeldBill } = await import('../../utils/heldBillsDb.js');
      await removeHeldBill(user.storeId, held.id);
      await refreshHeldBills();
      showToast('Held bill discarded.');
    } catch (error) {
      showToast(error?.message || 'The held bill could not be discarded.', 'error');
    }
  };
  const handleSaveAndPrint = async () => {
    const saved = await handleSave();
    if (saved) handlePrint();
  };
  const latest = useRef({});
  latest.current = { handleSave, handlePrint, handleSaveAndPrint, holdCurrentBill, resetBill };
  useEffect(() => {
    const onKey = (event) => {
      const target = event.target;
      const typing = target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable="true"]');
      const inDialog = target instanceof HTMLElement && target.closest('[role="dialog"]');
      if (event.key === 'Escape') {
        if (showHeldBills || showShortcutHelp || inDialog) { setShowHeldBills(false); setShowShortcutHelp(false); setPreviewModalOpen(false); setShareData(null); setVoiceOpen(false); }
        return;
      }
      if (inDialog || (typing && target.id !== 'product-search' && target.getAttribute('aria-label') !== 'Customer name')) return;
      if (event.altKey && event.key.toLowerCase() === 'n') { event.preventDefault(); document.getElementById('product-search')?.focus(); return; }
      if (event.key === 'F2') { event.preventDefault(); document.getElementById('product-search')?.focus(); }
      if (event.key === 'F4') { event.preventDefault(); document.querySelector('[aria-label="Customer name"]')?.focus(); }
      if (event.key === 'F8') { event.preventDefault(); void latest.current.handleSaveAndPrint(); }
      if (event.key === 'F9') { event.preventDefault(); void latest.current.holdCurrentBill(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showHeldBills, showShortcutHelp]);

  if (locked) {
    return (
      <Card className="max-w-lg mx-auto text-center py-12">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/10 text-red-400 flex items-center justify-center mb-4"><Lock /></div>
        <h2 className="text-xl font-bold text-white">Billing is locked</h2>
        <p className="text-slate-400 text-sm mt-2">Your plan has expired or the account is suspended. {role === 'owner' ? 'Renew to continue creating invoices.' : 'Ask the store owner to renew the plan.'}</p>
        {role === 'owner' && <Button className="mt-6" onClick={() => navigate('plans')}>View Plans</Button>}
      </Card>
    );
  }

  return (
    <div className={cn('billing-pos min-w-0 space-y-3 pb-4', keyboardOpen && 'billing-keyboard-open')}>
      <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between no-print">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-white md:text-2xl">
            {savedId ? 'Edit Invoice' : 'New Invoice'}
            <span className="text-xs font-semibold text-slate-400 border border-white/10 rounded-md px-2 py-0.5">{invoice.invoiceNumber}</span>
          </h1>
          <p className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            <Keyboard size={13} /> F2 Search · F4 Customer · F8 Save &amp; Print · F9 Hold
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setShowHeldBills((open) => !open)} aria-expanded={showHeldBills}>Held bills ({heldBills.length})</Button>
          <Button variant="secondary" onClick={() => setShowShortcutHelp(true)} aria-haspopup="dialog">Shortcuts (?)</Button>
          {role === 'worker' && permissions.canEditOrDeleteBill === true && <Button variant="secondary" onClick={() => setShowMyBills((isOpen) => !isOpen)} aria-expanded={showMyBills}>
            <FileText size={16} /> My bills ({myBills.length})
          </Button>}
        </div>
      </div>

      {role === 'worker' && showMyBills && <Card className="mb-4 p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Your recent bills</h2>
            <p className="text-xs text-slate-400 mt-1">You can reopen and edit bills created by your account.</p>
          </div>
          <Button variant="secondary" onClick={() => setShowMyBills(false)}>Close</Button>
        </div>
        {myBills.length ? <ul className="divide-y divide-white/10">
          {myBills.map((bill) => <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{bill.invoiceDetails?.invoiceNumber || 'Invoice'} · {bill.buyerDetails?.name || 'Cash Customer'}</p>
              <p className="text-xs text-slate-400 mt-1">{formatMoney(bill.totals?.grandTotal || 0)} · {bill.status === 'draft' ? 'Draft' : 'Saved'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {bill.status !== 'draft' && <B2BBillShare bill={bill} storeId={user?.storeId} userId={user?.uid} showToast={showToast} compact />}
              <Button variant="secondary" onClick={() => { onOpenBill?.(bill); setShowMyBills(false); }}>
                <PencilLine size={15} /> Edit bill
              </Button>
            </div>
          </li>)}
        </ul> : <p className="text-sm text-slate-400 py-3">No bills created by your account yet.</p>}
      </Card>}

      {showHeldBills && <Card className="mb-4 p-4"><div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold text-white">Parked bills · this device</h2><p className="text-xs text-slate-400">Held data is separated by active store and stays on this device.</p></div><Button variant="secondary" onClick={() => setShowHeldBills(false)}>Close</Button></div>{heldBills.length ? <ul className="mt-3 divide-y divide-white/10">{heldBills.map((held) => <li key={held.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-semibold text-white">{held.invoice?.invoiceNumber || 'Unnumbered bill'} · {held.buyer?.name || 'Cash Customer'}</p><p className="text-xs text-slate-400">{held.items?.length || 0} item lines · {new Date(held.heldAt).toLocaleString()}</p></div><div className="flex gap-2"><Button onClick={() => void resumeHeldBill(held)}>Resume</Button><Button variant="secondary" onClick={() => void discardHeldBill(held)}>Discard</Button></div></li>)}</ul> : <p className="py-4 text-sm text-slate-400">No held bills for this store.</p>}</Card>}
      {showShortcutHelp && <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 pt-[max(.5rem,env(safe-area-inset-top))] pb-[max(.5rem,env(safe-area-inset-bottom))] sm:p-4" role="dialog" aria-modal="true" aria-labelledby="pos-shortcuts-title"><section className="max-h-[88dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-xl border border-slate-600 bg-slate-900 p-5"><div className="flex items-center justify-between"><h2 id="pos-shortcuts-title" className="font-bold text-white">POS keyboard shortcuts</h2><button type="button" onClick={() => setShowShortcutHelp(false)} className="rounded-md px-2 py-1 text-slate-300" aria-label="Close shortcuts">×</button></div><dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm"><dt className="font-mono text-sky-200">F2</dt><dd className="text-slate-300">Focus item search</dd><dt className="font-mono text-sky-200">F4</dt><dd className="text-slate-300">Focus customer name</dd><dt className="font-mono text-sky-200">F8</dt><dd className="text-slate-300">Save and print bill</dd><dt className="font-mono text-sky-200">F9</dt><dd className="text-slate-300">Hold current bill</dd><dt className="font-mono text-sky-200">Alt+N</dt><dd className="text-slate-300">Quick add custom item</dd><dt className="font-mono text-sky-200">Esc</dt><dd className="text-slate-300">Close open POS panel</dd></dl></section></div>}
      {savedId && billEvents.length > 0 && <details className="mb-4 rounded-xl border border-white/10 bg-ink-900/60 px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-200">Invoice change history <span className="text-slate-500">({billEvents.length})</span></summary>
        <ol className="mt-3 space-y-2 border-l border-white/10 pl-4">
          {billEvents.map((event) => <li key={event.id} className="text-xs text-slate-400">
            <span className="font-semibold text-white">{String(event.action || 'updated').replaceAll('_', ' ')}</span>
            <span> by {event.actorEmail || 'team member'}</span>
            <span className="ml-2 text-slate-500">{event.changedAt?.toDate?.().toLocaleString('en-IN') || 'Just now'}</span>
          </li>)}
        </ol>
      </details>}

        <div className="min-w-0">
        <div className="mb-3 no-print"><Sections storeId={user?.storeId} sections={sections} error={sectionsError} value={sectionFilter} onChange={setSectionFilter} canManage={false} showToast={showToast} /></div>
        <div className="mb-3 flex flex-wrap items-center gap-2 no-print">
          <FastProductSearch inventory={sectionInventory} retailMode={userData?.storeType !== 'pharmacy'} onAddToBill={addSearchItemToBill} />
          {canWrite && <button type="button" onClick={() => setPackScannerOpen(true)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-2.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-300/15" aria-label="Pack Scan"><ScanLine size={15} /> Pack Scan</button>}
          {canWrite && <button type="button" onClick={() => setFullBillScanOpen(true)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-brand-sky/25 bg-brand-sky/10 px-2.5 text-xs font-semibold text-sky-100 hover:bg-brand-sky/15"><ScanLine size={15} /> Scan Full Bill</button>}
          <ProductSearch inventory={sectionInventory} barcodeInventory={inventory} retailMode={userData?.storeType !== 'pharmacy'} canViewPurchaseRateAndProfit={role === 'owner' || permissions.canViewPurchaseRateAndProfit === true}
            onPick={(nextItem) => setItems((current) => {
              if (nextItem.inventoryId) {
                const existingIndex = current.findIndex((item) => item.inventoryId === nextItem.inventoryId);
                if (existingIndex >= 0) return current.map((item, index) => index === existingIndex ? { ...item, qty: toNumber(item.qty) + 1 } : item);
              }
              const blankIndex = current.findIndex((item) => !item.description && !toNumber(item.rate));
              if (blankIndex >= 0) return current.map((item, index) => index === blankIndex ? nextItem : item);
              return [...current, nextItem];
            })}
            onBarcodeNotFound={(barcode) => navigate?.('inventory', { barcode })} />
          <Button variant="secondary" onClick={() => { setPickerOpen(true); }}><LayoutTemplate size={16} /> {template.name}</Button>
          <Button variant="secondary" onClick={() => setVoiceOpen((open) => !open)} aria-expanded={voiceOpen} disabled={savingSale}><Mic size={16} /> Speak a Bill</Button>
          <Button variant="secondary" onClick={findSubstitutes}>Find Substitute</Button>
          <Button variant="secondary" onClick={holdCurrentBill} disabled={savingSale || Boolean(savedId)}>Hold Bill · F9</Button>
          <Button variant="secondary" onClick={resetBill} disabled={savingSale}><FilePlus2 size={16} /> New</Button>
          {canWrite && <Button variant="secondary" onClick={handleSaveDraft} disabled={savingSale || Boolean(savedId && savedBill?.status !== 'draft')}><Save size={16} /> {savingSale ? 'Saving…' : 'Save Draft'}</Button>}
          <Button variant="secondary" onClick={handlePrint}><Printer size={16} /> Print</Button>
          <Button variant="secondary" onClick={handleDirectPrint}>Direct Bluetooth Print</Button>
          <Button variant="secondary" onClick={handlePdf} disabled={busy === 'pdf'}><FileDown size={16} /> PDF</Button>
          {savedBill && savedBill.status !== 'draft' && <B2BBillShare bill={savedBill} storeId={user?.storeId} userId={user?.uid} showToast={showToast} compact />}
          <Button variant="secondary" onClick={() => changeTaxMode(taxMode === 'none' ? 'intra' : 'none')} aria-pressed={taxMode !== 'none'} disabled={!canWrite}>{taxMode === 'none' ? 'Without GST' : 'GST On'}</Button>
          <Button variant="secondary" onClick={() => setB2BMode((enabled) => !enabled)} aria-pressed={b2bMode} disabled={!canWrite}>B2B Invoice {b2bMode ? 'On' : 'Off'}</Button>
          <Button variant="secondary" onClick={() => setShowPaymentDetails((visible) => !visible)} aria-pressed={showPaymentDetails} disabled={!canWrite}>UPI / Bank {showPaymentDetails ? 'On' : 'Off'}</Button>
          <Button variant="secondary" onClick={handleShare} disabled={busy === 'share'}><Share2 size={16} /> WhatsApp Share</Button>
          {canWrite && <Button onClick={handleSave} disabled={savingSale}><Save size={16} /> {savingSale ? 'Saving…' : 'Complete Sale'}</Button>}
        </div>

        <details className="mb-3 rounded-xl border border-white/10 bg-ink-900/70 p-4 no-print" aria-label="Optional customer details">
          <summary className="cursor-pointer text-sm font-semibold text-white">Customer Details (Optional)<span className="ml-2 text-xs font-normal text-slate-400">Walk-in cash bills need no details</span></summary>
          <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid min-w-0 gap-1 text-xs text-slate-400">Customer name
              <input aria-label="Customer name" list="billing-customer-options" value={buyer.name} onChange={(event) => { const value = event.target.value; const match = customers.find((customer) => customer.name?.trim().toLowerCase() === value.trim().toLowerCase()); if (match) pickCustomer(match.name); else editInvoiceDocument('buyer', 'name', value); }} disabled={!canWrite} autoComplete="off" className="field text-base" placeholder="Walk-in customer" />
              <datalist id="billing-customer-options">{customers.map((customer) => customer.name && <option key={customer.id || customer.name} value={customer.name} />)}</datalist>
            </label>
            <label className="grid min-w-0 gap-1 text-xs text-slate-400">Phone number<input type="tel" inputMode="tel" autoComplete="off" value={buyer.phone} onChange={(event) => editInvoiceDocument('buyer', 'phone', event.target.value)} disabled={!canWrite} className="field text-base" placeholder="Optional" /></label>
            <label className="grid min-w-0 gap-1 text-xs text-slate-400 sm:col-span-2">Address<input autoComplete="street-address" value={buyer.address} onChange={(event) => editInvoiceDocument('buyer', 'address', event.target.value)} disabled={!canWrite} className="field text-base" placeholder="Optional" /></label>
            <label className="grid min-w-0 gap-1 text-xs text-slate-400">GSTIN<input autoComplete="off" value={buyer.gstin} onChange={(event) => editInvoiceDocument('buyer', 'gstin', event.target.value)} disabled={!canWrite} className="field text-base" placeholder="Optional" /></label>
            <button type="button" onClick={() => { setBuyer(blankBuyer()); setRedeemPoints(''); }} disabled={!canWrite} className="min-h-11 self-end rounded-lg border border-white/10 px-3 text-sm font-semibold text-slate-300 hover:bg-white/[0.06] disabled:opacity-50">Clear customer details</button>
          </div>
        </details>

        {scannedPack && packDraft && <section className="mb-3 rounded-xl border border-emerald-300/25 bg-emerald-300/[0.06] p-4 no-print" aria-label="Scanned pack match and confirmation">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-bold text-white">Pack scan · verify details</h2><p className="mt-1 text-xs text-slate-400">Scanned values are editable. Check faded print before adding.</p></div><button type="button" onClick={() => { setScannedPack(null); setPackDraft(null); }} className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-white/10" aria-label="Dismiss pack scan">Dismiss</button></div>
          {packMatches?.matches?.length > 0 ? <div className="mt-3 grid gap-2">{packMatches.matches.map(({ item, score }) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-ink-950/60 p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{item.name} <span className="text-xs font-normal text-slate-400">· {Math.round(score * 100)}% match</span></p><p className="mt-1 text-xs text-slate-400">Stock {item.qty ?? 0} · Price {formatMoney(item.sellingPrice || item.rate || 0)} · MRP ₹{Number(item.mrp || 0)}{item.batchNo ? ` · Batch ${item.batchNo}` : ''}</p></div><Button type="button" size="sm" onClick={() => applyScannedPackToBill(packMatches.scan, item)}>Add to Bill</Button></article>)}</div> : <>
            {packMatches?.catalogMatches?.length > 0 && <div className="mt-3"><p className="text-xs font-semibold text-sky-200">Master catalog suggestions</p><div className="mt-2 flex flex-wrap gap-2">{packMatches.catalogMatches.map(({ item }, index) => <button type="button" key={`${item.name || item.productName}-${index}`} onClick={() => setPackDraft((current) => ({ ...current, name: item.name || item.productName || current.name, saltComposition: item.composition || current.saltComposition, packSize: item.packSize || current.packSize, mrp: current.mrp ?? item.mrp }))} className="rounded-lg border border-sky-300/20 px-3 py-2 text-xs text-sky-100">Use {item.name || item.productName}</button>)}</div></div>}
            <div className="mt-3 grid grid-cols-2 gap-2"><label className="col-span-2 grid gap-1 text-xs text-slate-400">Product name<input value={packDraft.name} onChange={(event) => setPackDraft((current) => ({ ...current, name: event.target.value }))} className="field text-sm" /></label><label className="grid gap-1 text-xs text-slate-400">MRP<input type="number" min="0" step="0.01" value={packDraft.mrp ?? ''} onChange={(event) => setPackDraft((current) => ({ ...current, mrp: event.target.value === '' ? null : Number(event.target.value) }))} className="field text-sm" /></label><label className="grid gap-1 text-xs text-slate-400">Quantity<input type="number" min="1" max="9999" step="1" value={packDraft.qty} onChange={(event) => setPackDraft((current) => ({ ...current, qty: event.target.value }))} className="field text-sm" /></label><label className="grid gap-1 text-xs text-slate-400">Batch number<input value={packDraft.batchNo} onChange={(event) => setPackDraft((current) => ({ ...current, batchNo: event.target.value }))} className="field text-sm" /></label><label className="grid gap-1 text-xs text-slate-400">Expiry date<input type="date" value={packDraft.expiryDate} onChange={(event) => setPackDraft((current) => ({ ...current, expiryDate: event.target.value }))} className="field text-sm" /></label><label className="col-span-2 grid gap-1 text-xs text-slate-400">Salt / composition<input value={packDraft.saltComposition} onChange={(event) => setPackDraft((current) => ({ ...current, saltComposition: event.target.value }))} className="field text-sm" /></label></div>
            <div className="mt-3 flex flex-wrap gap-2"><Button type="button" onClick={() => void savePackItemAndBill()} disabled={!packDraft.name.trim()}>Add to Bill &amp; Save Item</Button><Button type="button" variant="secondary" onClick={addQuickPackToBill} disabled={!packDraft.name.trim()}>Add Quick Item to Bill Only</Button></div>
          </>}
        </section>}

        {substitutes.length > 0 && <section className="mb-3 rounded-xl border border-sky-400/20 bg-sky-400/5 p-3 no-print" aria-label="In-stock salt substitutes"><p className="text-sm font-semibold text-white">Same-composition alternatives in stock</p><div className="mt-2 flex flex-wrap gap-2">{substitutes.map((item) => <button type="button" key={item.id} onClick={() => selectSubstitute(item)} className="rounded-lg border border-slate-600 px-3 py-2 text-left text-xs text-slate-200">{item.name} · {item.qty} in stock</button>)}</div></section>}

        <section className="mb-3 rounded-xl border border-white/10 bg-ink-900/70 p-4 no-print"><label className="flex items-center gap-3 text-sm font-semibold text-white"><input type="checkbox" checked={homeDelivery} onChange={(event) => setHomeDelivery(event.target.checked)} disabled={!canWrite} /> Arrange home delivery for this bill</label>  {homeDelivery && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-xs text-slate-400">Customer mobile<input type="tel" inputMode="tel" autoComplete="off" value={buyer.phone} onChange={(event) => editInvoiceDocument('buyer', 'phone', event.target.value)} className="field text-base" required /></label><label className="grid gap-1 text-xs text-slate-400 sm:col-span-2">Delivery address<textarea autoComplete="off" value={buyer.address} onChange={(event) => editInvoiceDocument('buyer', 'address', event.target.value)} className="field min-h-20 text-base" required /></label><p className="text-xs text-slate-400">This delivery will appear in the Deliveries queue after the bill is saved.</p></div>}</section>
  {requiresDrugDetails && <section className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 no-print" aria-label="Prescription details"><p className="mb-3 text-sm font-semibold text-amber-100">Schedule H / H1 medicine in this bill · capture prescription details</p><div className="grid gap-3 sm:grid-cols-3"><label className="grid gap-1 text-xs text-slate-400">Doctor name<input autoComplete="off" value={buyer.doctorName} onChange={(event) => editInvoiceDocument('buyer', 'doctorName', event.target.value)} className="field text-base" placeholder="Prescribing doctor" /></label><label className="grid gap-1 text-xs text-slate-400">Patient name<input autoComplete="off" value={buyer.patientName} onChange={(event) => editInvoiceDocument('buyer', 'patientName', event.target.value)} className="field text-base" placeholder="Patient name" /></label><label className="grid gap-1 text-xs text-slate-400">Patient age<input type="number" inputMode="numeric" autoComplete="off" value={buyer.patientAge} onChange={(event) => editInvoiceDocument('buyer', 'patientAge', event.target.value)} className="field text-base" placeholder="Age" /></label></div></section>}
  {selectedCustomer && <section className="mb-3 flex flex-col gap-3 rounded-xl border border-brand-green/20 bg-brand-green/[0.05] p-4 sm:flex-row sm:items-end sm:justify-between no-print" aria-label="Customer loyalty points"><div><p className="font-semibold text-white">{selectedCustomer.name} · {pointsAvailable} loyalty points</p><p className="text-xs text-slate-400">Earn {loyaltyConfig.pointsPerHundred ?? 1} point(s) per ₹100 on fully paid bills.</p></div><label className="grid gap-1 text-xs text-slate-400">Redeem points<input type="number" inputMode="numeric" autoComplete="off" min="0" max={pointsAvailable} step="1" value={redeemPoints} onChange={(event) => setRedeemPoints(event.target.value)} className="field w-40 text-base" />{pointsRedeemed > 0 && <span>Discount {formatMoney(redemptionValue)}</span>}</label></section>}
  {b2bMode && <section className="mb-3 grid gap-3 rounded-xl border border-brand-sky/20 bg-brand-sky/[0.06] p-4 sm:grid-cols-2 lg:grid-cols-3 no-print" aria-label="Optional B2B buyer details">
          <label className="grid gap-1 text-xs text-slate-400">Buyer Business / Shop Name<input value={buyer.businessName || buyer.name} onChange={(event) => setBuyer((current) => ({ ...current, businessName: event.target.value, name: event.target.value }))} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
          <label className="grid gap-1 text-xs text-slate-400">Buyer GSTIN<input value={buyer.gstin} onChange={(event) => editInvoiceDocument('buyer', 'gstin', event.target.value)} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
          <label className="grid gap-1 text-xs text-slate-400">Buyer DL No. (optional)<input value={buyer.dlNumber} onChange={(event) => editInvoiceDocument('buyer', 'dlNumber', event.target.value)} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
          <label className="grid gap-1 text-xs text-slate-400">Buyer Phone<input type="tel" inputMode="tel" value={buyer.phone} onChange={(event) => editInvoiceDocument('buyer', 'phone', event.target.value)} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
          <label className="grid gap-1 text-xs text-slate-400 sm:col-span-2">Buyer Address<input value={buyer.address} onChange={(event) => editInvoiceDocument('buyer', 'address', event.target.value)} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
          <label className="grid gap-1 text-xs text-slate-400">Place of Supply<input value={invoice.placeOfSupply} onChange={(event) => editInvoiceDocument('invoice', 'placeOfSupply', event.target.value)} autoComplete="off" className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-base text-white" /></label>
        </section>}
        {voiceOpen && <div className="mb-3 no-print"><VoiceBillingAssistant inventory={inventory} onApply={applyVoiceDraft} /></div>}

        <div className="min-w-0">
          <div className="mb-3 flex justify-end no-print">
            <Button variant="secondary" onClick={() => { setPreviewZoom(1); setPreviewModalOpen(true); }}><Maximize2 size={16} /> Expand preview</Button>
          </div>
          <div className="invoice-preview-viewport min-w-0 overflow-x-auto rounded-2xl bg-slate-300/90 p-3 sm:p-5">
            <InvoicePreview ref={paperRef} doc={docData} templateId={templateId} />
          </div>
        </div>
      </div>

      {canWrite && <div className="billing-mobile-actions no-print xl:hidden">
        <div className="billing-mobile-actions-inner flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-ink-900/80 px-4 py-3">
          <div>
            <div className="text-[10px] uppercase text-slate-400">Total</div>
            <div className="text-lg font-extrabold text-white tabular">{formatMoney(totals.grandTotal)}</div>
          </div>
          <Button onClick={handleSave} disabled={savingSale}><Save size={16} /> {savingSale ? 'Saving…' : savedId ? 'Complete / Update' : 'Complete sale'}</Button>
        </div>
      </div>}

      {previewModalOpen && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-ink-950/95 p-3 backdrop-blur sm:p-6 no-print" style={{ paddingTop: 'max(.75rem, var(--safe-area-inset-top, env(safe-area-inset-top, 0px)))', paddingBottom: 'max(.75rem, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))' }} role="dialog" aria-modal="true" aria-labelledby="invoice-preview-title">
          <header className="mb-3 flex shrink-0 items-center justify-between gap-3 border-b border-white/10 pb-3">
            <h2 id="invoice-preview-title" className="text-sm font-bold text-white sm:text-base">Live invoice preview</h2>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setPreviewZoom((zoom) => Math.max(0.6, Math.round((zoom - 0.2) * 10) / 10))} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Zoom out"><ZoomOut size={18} /></button>
              <span className="min-w-12 text-center text-xs tabular-nums text-slate-400">{Math.round(previewZoom * 100)}%</span>
              <button type="button" onClick={() => setPreviewZoom((zoom) => Math.min(2, Math.round((zoom + 0.2) * 10) / 10))} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Zoom in"><ZoomIn size={18} /></button>
              <button type="button" onClick={() => setPreviewModalOpen(false)} className="ml-2 rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Close preview"><X size={18} /></button>
            </div>
          </header>
          <div className="invoice-preview-viewport min-h-0 flex-1 overflow-auto rounded-xl bg-slate-300/90 p-3 sm:p-6">
            <InvoicePreview doc={docData} templateId={templateId} id="invoice-modal-print" zoom={previewZoom} />
          </div>
        </div>
      )}

      <TemplatePicker isOpen={pickerOpen} onClose={() => setPickerOpen(false)} value={templateId} onChange={changeTemplate}
        accent={accent} onAccentChange={setAccent} sampleDoc={sampleDoc} />
      <ShareSheet file={shareData?.file} fileName={shareData?.fileName} text={shareData?.text} onClose={() => setShareData(null)} showToast={showToast} />
      {packScannerOpen && <Suspense fallback={null}><SmartPackScannerModal onComplete={(scan) => { setScannedPack(scan); setPackDraft({ ...scan, qty: '1' }); setPackScannerOpen(false); }} onSkip={(scan) => { setScannedPack(scan); setPackDraft({ ...scan, qty: '1' }); setPackScannerOpen(false); }} onClose={() => setPackScannerOpen(false)} /></Suspense>}
      {fullBillScanOpen && <FullBillScanner onFill={applyFullBillScan} onClose={() => setFullBillScanOpen(false)} showToast={showToast} />}
    </div>
  );
}
