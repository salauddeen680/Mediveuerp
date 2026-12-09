import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { staffDisplayName, isFirebaseUid } from '../lib/staffIdentity';
import { Download, FileSpreadsheet } from 'lucide-react';
// 🔥 YAHAN EXPORT ENGINE KO LINK KIYA HAI 🔥
import { exportGSTR1, exportToCSV } from '../utils/excelExport';
import { documentLabel } from '../lib/invoice';
import { toNumber } from '../lib/format';
import B2BBillShare from './billing/B2BBillShare';

const CAReports = React.lazy(() => import('./reports/CAReports.jsx'));

// Card ka design wahi same rakha hai
const Card = ({ children, className = '' }) => (
  <div className={`bg-slate-800/50 backdrop-blur-sm border border-slate-700/50 rounded-xl p-6 shadow-xl ${className}`}>
    {children}
  </div>
);

export default function Reports({ data, onOpenBill, storeId, userId, role = 'owner', canViewReportsAndGst = true }) {
  const [showCAReports, setShowCAReports] = useState(false);
  const [staffFilter, setStaffFilter] = useState('all');
  const [activityDate, setActivityDate] = useState('');
  const [reportPeriod, setReportPeriod] = useState('thisMonth');
  const [customStart, setCustomStart] = useState(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`);
  const [customEnd, setCustomEnd] = useState(new Date().toISOString().slice(0, 10));
  const [staff, setStaff] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [payroll, setPayroll] = useState([]);
  useEffect(() => {
    if (role !== 'owner' || !storeId) {
      setStaff([]);
      return undefined;
    }
    let cancelled = false;
    getDocs(collection(db, 'stores', storeId, 'members'))
      .then((snapshot) => {
        if (!cancelled) setStaff(snapshot.docs.map((member) => ({ id: member.id, ...member.data() })));
      })
      .catch((error) => console.warn('Store staff could not be loaded for reports:', error));
    return () => { cancelled = true; };
  }, [role, storeId]);
  useEffect(() => {
    if (role !== 'owner' || !storeId) { setPurchases([]); return undefined; }
    let cancelled = false;
    getDocs(collection(db, 'stores', storeId, 'purchases'))
      .then((snapshot) => {
        if (!cancelled) setPurchases(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      })
      .catch((error) => console.warn('Purchase entries could not be loaded for accounting:', error));
    return () => { cancelled = true; };
  }, [role, storeId]);
  useEffect(() => {
    if (!['owner', 'accountant'].includes(role) || !storeId) { setPayroll([]); return undefined; }
    let cancelled = false;
    getDocs(collection(db, 'stores', storeId, 'payroll'))
      .then((snapshot) => {
        if (!cancelled) setPayroll(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      })
      .catch((error) => console.warn('Payroll could not be loaded for accounting:', error));
    return () => { cancelled = true; };
  }, [role, storeId]);
  const allBills = (data?.bills || []).filter((bill) => bill.status !== 'draft' && !['estimate', 'proforma'].includes(bill.invoiceDetails?.docType));
  const staffByUid = useMemo(() => new Map(staff.map((member) => [member.uid || member.id, member])), [staff]);
  const staffLabel = (uid, name, email, roleName) => {
    const member = staffByUid.get(uid) || {};
    const safeName = isFirebaseUid(name) ? '' : name;
    return staffDisplayName({ name: safeName || member.name || member.displayName, email: email || member.email, role: roleName || member.role });
  };
  const staffOptions = useMemo(() => {
    const people = new Map();
    staff.forEach((member) => {
      if (member.status === 'active') people.set(member.uid || member.id, staffDisplayName({ name: member.name || member.displayName, email: member.email, role: member.role }));
    });
    allBills.forEach((bill) => {
      const creatorUid = bill.createdByUid || bill.createdBy || '';
      const editorUid = bill.lastEditedByUid || bill.lastEditedBy || creatorUid;
      if (creatorUid && !people.has(creatorUid)) people.set(creatorUid, staffLabel(creatorUid, bill.createdByName, bill.createdByEmail, bill.createdByRole));
      if (editorUid && !people.has(editorUid)) people.set(editorUid, staffLabel(editorUid, bill.lastEditedByName || bill.createdByName, bill.lastEditedByEmail || bill.createdByEmail, bill.lastEditedByRole || bill.createdByRole));
    });
    return [...people].map(([uid, name]) => ({ uid, name }));
  }, [allBills, staff, staffByUid]);
  const billsArray = allBills.filter((bill) => {
    const creator = bill.createdByUid || bill.createdBy || '';
    const editor = bill.lastEditedByUid || bill.lastEditedBy || creator;
    if (role === 'owner' && staffFilter !== 'all' && creator !== staffFilter && editor !== staffFilter) return false;
    if (role === 'owner' && activityDate) {
      const timestamp = bill.createdAt?.toDate?.() || new Date(bill.createdAt?.seconds ? bill.createdAt.seconds * 1000 : bill.createdAt || 0);
      if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString().slice(0, 10) !== activityDate) return false;
    }
    return true;
  });
  if (!canViewReportsAndGst) return <Card><h1 className="text-lg font-bold text-white">Reports are restricted</h1><p className="mt-2 text-sm text-slate-400">Ask the store owner to grant Reports and GST access.</p></Card>;

  // Total Revenue Calculation (Safe way)
  const totalSales = billsArray.reduce((sum, b) => {
    const amount = b?.totals?.grandTotal ?? b?.total ?? 0;
    return sum + toNumber(amount);
  }, 0);
  const gstSummary = billsArray.reduce((summary, bill) => {
    summary.taxable += toNumber(bill.totals?.taxableValue);
    summary.cgst += toNumber(bill.totals?.cgst);
    summary.sgst += toNumber(bill.totals?.sgst);
    summary.igst += toNumber(bill.totals?.igst);
    return summary;
  }, { taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  gstSummary.totalTax = gstSummary.cgst + gstSummary.sgst + gstSummary.igst;
  const documentSummary = billsArray.reduce((summary, bill) => {
    const type = bill.invoiceDetails?.docType || 'tax-invoice';
    summary[type] = (summary[type] || 0) + 1;
    return summary;
  }, {});

  // Naye bills sabse upar dikhane ke liye Sorting (Safe date reading)
  const sortedBills = [...billsArray].sort((a, b) => {
    const timeA = a.createdAt?.seconds || (typeof a.createdAt === 'number' ? a.createdAt / 1000 : 0);
    const timeB = b.createdAt?.seconds || (typeof b.createdAt === 'number' ? b.createdAt / 1000 : 0);
    return timeB - timeA;
  });
  const recordDate = (record) => {
    const raw = record.invoiceDetails?.date || record.date || record.createdAt;
    const date = raw?.toDate ? raw.toDate() : raw?.seconds ? new Date(raw.seconds * 1000) : new Date(raw || 0);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  };
  const todayKey = new Date().toISOString().slice(0, 10);
  const monthStart = `${todayKey.slice(0, 7)}-01`;
  const lastMonthDate = new Date(); lastMonthDate.setMonth(lastMonthDate.getMonth() - 1);
  const quarterStart = `${todayKey.slice(0, 4)}-${String(Math.floor(new Date().getMonth() / 3) * 3 + 1).padStart(2, '0')}-01`;
  const rangeStart = reportPeriod === 'thisMonth' ? monthStart : reportPeriod === 'lastMonth' ? `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}-01` : reportPeriod === 'thisQuarter' ? quarterStart : customStart;
  const rangeEnd = reportPeriod === 'thisMonth' ? todayKey : reportPeriod === 'lastMonth' ? new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth() + 1, 0).toISOString().slice(0, 10) : reportPeriod === 'thisQuarter' ? todayKey : customEnd;
  const within = (record, start, end) => { const date = recordDate(record); return date && date >= start && date <= end; };
  const inventoryById = new Map((data?.inventory || []).map((item) => [item.id, item]));
  const profitFor = (start, end) => {
    const rangeBills = allBills.filter((bill) => within(bill, start, end));
    const rangeExpenses = (data?.expenses || []).filter((entry) => within(entry, start, end));
    const grossSales = rangeBills.reduce((sum, bill) => sum + toNumber(bill.totals?.grandTotal ?? bill.total), 0);
    const estimatedItemProfit = rangeBills.reduce((sum, bill) => sum + (bill.items || bill.lineItems || []).reduce((lineSum, line) => {
      const inventoryItem = inventoryById.get(line.inventoryId || line.productId || line.id) || {};
      const qty = toNumber(line.qty ?? line.quantity);
      const sale = toNumber(line.taxableValue ?? line.amount ?? line.total ?? (qty * toNumber(line.rate ?? line.price ?? line.sellingPrice)));
      const cost = toNumber(line.purchasePrice ?? line.costPrice ?? line.purchaseRate ?? inventoryItem.purchasePrice ?? inventoryItem.costPrice ?? inventoryItem.purchaseRate);
      return lineSum + sale - cost * qty;
    }, 0), 0);
    const totalExpenses = rangeExpenses.reduce((sum, entry) => sum + toNumber(entry.amount), 0);
    return { grossSales, estimatedItemProfit, totalExpenses, trueNetProfit: estimatedItemProfit - totalExpenses };
  };
  const todayProfit = profitFor(todayKey, todayKey);
  const monthProfit = profitFor(monthStart, todayKey);
  const customProfit = profitFor(rangeStart, rangeEnd);
  const gstRangeBills = allBills.filter((bill) => within(bill, rangeStart, rangeEnd));
  const hsnSummary = gstRangeBills.flatMap((bill) => bill.items || bill.lineItems || []).reduce((summary, line) => {
    const slab = toNumber(line.gstPercent ?? line.taxRate);
    const qty = toNumber(line.qty ?? line.quantity);
    const taxable = toNumber(line.taxableValue ?? line.amount ?? (qty * toNumber(line.rate ?? line.price)));
    const key = `${line.hsn || 'Unspecified'} · ${slab}%`;
    summary[key] = (summary[key] || 0) + taxable;
    return summary;
  }, {});
  const exportExpenses = () => exportToCSV((data?.expenses || []).filter((entry) => within(entry, rangeStart, rangeEnd)).map((entry) => ({ Date: recordDate(entry), Category: entry.category || '', Amount: entry.amount || 0, Mode: entry.mode || '', Note: entry.note || '' })), 'Expenses.csv');
  const exportStock = () => exportToCSV((data?.inventory || []).map((item) => ({ Item: item.name || '', SKU: item.sku || '', Quantity: item.qty ?? item.stock ?? 0, 'Unit Cost': item.purchasePrice ?? item.costPrice ?? item.purchaseRate ?? 0, Valuation: Number(item.qty ?? item.stock ?? 0) * Number(item.purchasePrice ?? item.costPrice ?? item.purchaseRate ?? 0) })), 'Stock-Valuation.csv');

  // 🔥 CUSTOM SALES REPORT EXPORTER 🔥
  const handleDownloadBasicSales = () => {
    const formattedData = sortedBills.map((bill, i) => {
      let dateObj = new Date();
      if (bill.createdAt?.seconds) dateObj = new Date(bill.createdAt.seconds * 1000);
      else if (typeof bill.createdAt === 'number') dateObj = new Date(bill.createdAt);

      return {
        'S.No': i + 1,
        'Date': dateObj.toLocaleDateString('en-IN'),
        'Invoice Number': bill.invoiceDetails?.invoiceNumber || `INV-${i+1}`,
        'Customer Name': bill.buyerDetails?.name || 'Unknown',
        'Customer GST': bill.buyerDetails?.gstin || 'N/A',
        'Taxable Amount': toNumber(bill.totals?.taxableValue).toFixed(2),
        'Total GST': toNumber(bill.totals?.gstTotal ?? (toNumber(bill.totals?.cgst) + toNumber(bill.totals?.sgst) + toNumber(bill.totals?.igst))).toFixed(2),
        'Grand Total': toNumber(bill.totals?.grandTotal).toFixed(2)
      };
    });

    exportToCSV(formattedData, `Basic_Sales_Report_${new Date().toLocaleDateString('en-IN')}.csv`);
  };

  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-6 font-sans">
      
      {/* HEADER SECTION WITH ACTION BUTTONS */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
        <div>
          <h1 className="text-2xl font-black text-white">Financial Reports</h1>
          <p className="text-slate-400 text-sm mt-1 font-semibold">Track your revenue and generate GST reports</p>
        </div>
        <div className="flex flex-wrap gap-3 w-full md:w-auto">
          <button 
            onClick={handleDownloadBasicSales}
            className="flex-1 md:flex-none flex items-center justify-center bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg font-bold transition-all shadow-md"
          >
            <FileSpreadsheet size={18} className="mr-2" /> Sales Report
          </button>
          <button 
            onClick={() => exportGSTR1(gstRangeBills)}
            className="flex-1 md:flex-none flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-lg font-bold transition-all shadow-md"
          >
            <Download size={18} className="mr-2" /> GST (GSTR-1) Report
          </button>
          <button onClick={exportExpenses} className="flex-1 md:flex-none rounded-lg border border-slate-600 px-4 py-2.5 text-sm font-bold text-white">Expenses CSV</button>
          <button onClick={exportStock} className="flex-1 md:flex-none rounded-lg border border-slate-600 px-4 py-2.5 text-sm font-bold text-white">Stock CSV</button>
          <button type="button" onClick={() => setShowCAReports((visible) => !visible)} className="flex-1 md:flex-none rounded-lg border border-sky-500/40 px-4 py-2.5 text-sm font-bold text-sky-100">CA reports &amp; Drug Register</button>
        </div>
      </div>
      
      {role === 'owner' && <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-700 bg-slate-800/60 p-4" aria-label="Staff activity filters">
        <div><label htmlFor="staff-activity-filter" className="mb-1 block text-xs font-bold text-slate-400">Staff Activity</label><select id="staff-activity-filter" value={staffFilter} onChange={(event) => setStaffFilter(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white"><option value="all">All staff</option>{staffOptions.map((staff) => <option key={staff.uid} value={staff.uid}>{staff.name}</option>)}</select></div>
        <div><label htmlFor="staff-activity-date" className="mb-1 block text-xs font-bold text-slate-400">Collection date</label><input id="staff-activity-date" type="date" value={activityDate} onChange={(event) => setActivityDate(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" /></div>
        <p className="text-xs text-slate-400">Showing {billsArray.length} completed sale{billsArray.length === 1 ? '' : 's'} · Total collections ₹{totalSales.toFixed(2)}</p>
      </section>}

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-700 bg-slate-800/60 p-4" aria-label="GST report date range">
        <div><label htmlFor="report-period" className="mb-1 block text-xs font-bold text-slate-400">Report period</label><select id="report-period" value={reportPeriod} onChange={(event) => setReportPeriod(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white"><option value="thisMonth">This month</option><option value="lastMonth">Last month</option><option value="thisQuarter">This quarter</option><option value="custom">Custom range</option></select></div>
        {reportPeriod === 'custom' && <><div><label htmlFor="report-start" className="mb-1 block text-xs font-bold text-slate-400">Start date</label><input id="report-start" type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" /></div><div><label htmlFor="report-end" className="mb-1 block text-xs font-bold text-slate-400">End date</label><input id="report-end" type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" /></div></>}
        <p className="text-xs text-slate-400">GST, HSN and exports: {rangeStart} to {rangeEnd}</p>
      </section>

      {showCAReports && <React.Suspense fallback={<div className="rounded-xl border border-slate-700 bg-slate-800 p-4 text-sm text-slate-400">Loading CA reports…</div>}><CAReports data={{ ...(data || {}), purchases, payroll }} storeId={storeId} startDate={rangeStart} endDate={rangeEnd} /></React.Suspense>}

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3" aria-label="True net profit summaries">
        {[['Today', todayProfit], ['This Month', monthProfit], ['Selected Range', customProfit]].map(([label, summary]) => <Card key={label}><h3 className="text-sm font-bold uppercase tracking-wide text-slate-400">{label} · True Net Profit</h3><p className="mt-2 break-words text-xl font-black text-emerald-300 sm:text-2xl">₹{summary.trueNetProfit.toFixed(2)}</p><dl className="mt-3 grid grid-cols-2 gap-2 text-xs"><dt className="text-slate-400">Gross sales</dt><dd className="text-right text-white">₹{summary.grossSales.toFixed(2)}</dd><dt className="text-slate-400">Estimated item profit</dt><dd className="text-right text-white">₹{summary.estimatedItemProfit.toFixed(2)}</dd><dt className="text-slate-400">Expenses</dt><dd className="text-right text-white">₹{summary.totalExpenses.toFixed(2)}</dd></dl></Card>)}
      </section>

      {/* TOP SECTION: Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="border-t-4 border-t-emerald-500 bg-emerald-500/5">
          <h3 className="text-slate-400 text-sm font-bold uppercase tracking-wider">Total Revenue</h3>
          <div className="mt-2 break-words text-2xl font-black text-emerald-400 sm:text-4xl">₹{totalSales.toFixed(2)}</div>
        </Card>
        <Card className="border-t-4 border-t-blue-500 bg-blue-500/5">
          <h3 className="text-slate-400 text-sm font-bold uppercase tracking-wider">Total Invoices Generated</h3>
          <div className="text-4xl font-black text-blue-400 mt-2">{billsArray.length}</div>
        </Card>
      </div>

      <Card>
        <h2 className="text-lg font-bold text-white">GST summary · completed documents only</h2>
        <p className="mt-1 text-xs text-slate-400">Estimates, proforma invoices, and drafts are excluded from revenue and tax totals.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[['Taxable Value', gstSummary.taxable], ['CGST', gstSummary.cgst], ['SGST', gstSummary.sgst], ['IGST', gstSummary.igst], ['Total Tax', gstSummary.totalTax], ['Grand Total', totalSales]].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-700 bg-slate-900/70 p-3"><p className="text-xs font-semibold text-slate-400">{label}</p><p className="mt-1 text-base font-black tabular text-white">₹{toNumber(value).toFixed(2)}</p></div>)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Invoice document type summary">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-400">Document types</span>
          {Object.entries(documentSummary).map(([type, count]) => <span key={type} className="rounded-full border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-200">{documentLabel(type)} · {count}</span>)}
          {!Object.keys(documentSummary).length && <span className="text-xs text-slate-500">No completed documents</span>}
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold text-white">HSN & tax slab summary</h2>
        <p className="mt-1 text-xs text-slate-400">Taxable values grouped by HSN and the rate stored on invoice items for the selected date range.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-slate-700 text-left text-xs text-slate-400"><th className="p-2">HSN · Tax Slab</th><th className="p-2 text-right">Taxable Value</th></tr></thead><tbody>{Object.entries(hsnSummary).map(([label, value]) => <tr key={label} className="border-b border-slate-800"><td className="p-2 text-white">{label}</td><td className="p-2 text-right text-white">₹{toNumber(value).toFixed(2)}</td></tr>)}{!Object.keys(hsnSummary).length && <tr><td colSpan={2} className="p-3 text-center text-slate-500">No HSN data for this period.</td></tr>}</tbody></table></div>
      </Card>

      {/* BOTTOM SECTION: Invoice List */}
      <Card className="p-0 overflow-hidden mt-6">
        <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-900">
          <h3 className="text-lg font-bold text-white flex items-center">
            <FileSpreadsheet className="mr-2 text-blue-400" size={20}/> Recent Invoices History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-900 text-slate-400 border-b border-slate-800 uppercase tracking-wider text-xs">
              <tr>
                <th className="p-4 font-bold">Date & Time</th>
                <th className="p-4 font-bold">Invoice No.</th>
                <th className="p-4 font-bold">Party Name</th>
                {role === 'owner' && <><th className="p-4 font-bold">Created By</th><th className="p-4 font-bold">Last Edited By</th></>}
                <th className="p-4 font-bold">Total Amount</th>
                <th className="p-4 text-center font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {sortedBills.length > 0 ? (
                sortedBills.map((bill, i) => {
                  let dateObj = new Date();
                  if (bill.createdAt?.seconds) {
                    dateObj = new Date(bill.createdAt.seconds * 1000);
                  } else if (typeof bill.createdAt === 'number') {
                    dateObj = new Date(bill.createdAt);
                  }
                  
                  const dateStr = dateObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                  const timeStr = dateObj.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
                  
                  const amount = bill.totals?.grandTotal || bill.total || 0;
                  const partyName = bill.buyerDetails?.name || bill.customerName || 'Unknown Party';
                  const invNo = bill.invoiceDetails?.invoiceNumber || `INV-${i+1}`;
                  const creatorUid = bill.createdByUid || bill.createdBy || '';
                  const editorUid = bill.lastEditedByUid || bill.lastEditedBy || creatorUid;
                  const creatorLabel = creatorUid ? staffLabel(creatorUid, bill.createdByName, bill.createdByEmail, bill.createdByRole) : '—';
                  const editorLabel = editorUid ? staffLabel(editorUid, bill.lastEditedByName || bill.createdByName, bill.lastEditedByEmail || bill.createdByEmail, bill.lastEditedByRole || bill.createdByRole) : '—';

                  return (
                    <tr key={i} className="hover:bg-slate-800/50 transition-colors">
                      <td className="p-4 text-slate-300">
                        <div className="font-bold">{dateStr}</div>
                        <div className="text-[11px] font-semibold text-slate-500">{timeStr}</div>
                      </td>
                      <td className="p-4 text-blue-400 font-bold">{invNo}</td>
                      <td className="p-4 text-white font-bold uppercase">{partyName}</td>
                      {role === 'owner' && <><td className="p-4 text-slate-300">{creatorLabel}</td><td className="p-4 text-slate-300">{editorLabel}</td></>}
                      <td className="p-4 font-black text-emerald-400">₹{toNumber(amount).toFixed(2)}</td>
                      <td className="p-4 text-center">
                        <div className="flex flex-wrap justify-center gap-2">
                          <button
                            onClick={() => onOpenBill?.(bill)}
                            className="text-blue-400 hover:text-white font-bold text-xs bg-blue-500/10 hover:bg-blue-600 px-4 py-2 rounded-md border border-blue-500/20 transition-all cursor-pointer shadow-sm"
                          >
                            Open invoice
                          </button>
                          <B2BBillShare bill={bill} storeId={storeId} userId={userId} compact />
                        </div>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={role === 'owner' ? 7 : 5} className="text-center py-12 text-slate-500 font-bold">
                    No invoices generated yet. Generate a bill from the POS section.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
