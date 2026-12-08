import { BarChart3, Barcode, Boxes, Pill, Receipt, ShieldCheck, ShoppingBasket, Shirt, Smartphone, Store, Tags, Truck, Users } from 'lucide-react';

export const BUSINESS_PROFILES = [
  {
    name: 'Medical & Pharmacy',
    summary: 'Batch, expiry and FEFO stock control, loose tablet and strip billing, salt substitute search, and a Schedule H/H1 drug register with doctor and patient details.',
    sections: [
      { icon: Pill, title: 'Batch, expiry & FEFO stock', features: ['Multi-batch stock with FEFO workflows for picking the right batch', 'Expiry alerts in Smart Alerts so near-expiry medicines sell first', 'Batch number and expiry printed on each invoice line', 'Medicine master catalogue with 2.5–3.5 lakh medicine records'] },
      { icon: Receipt, title: 'Pharmacy billing', features: ['Loose tablet and strip-to-tablet billing with pack type on each line', 'MRP, free quantity and discount columns on A4 pharmacy invoices', 'Compact A5 counter bill with patient and doctor details', 'Thermal 58mm and 80mm receipts for counter printers'] },
      { icon: ShieldCheck, title: 'Compliance & registers', features: ['Schedule H/H1 drug register with doctor and patient capture', 'Drug licence (D.L.) and FSSAI fields on invoices', 'Salt and composition substitute finder for out-of-stock medicines'] },
    ],
  },
  {
    name: 'Kirana & Grocery',
    summary: 'Fast barcode checkout, unit-based billing for loose goods, MRP and expiry tracking, and a customer khata for daily credit.',
    sections: [
      { icon: Barcode, title: 'Fast barcode checkout', features: ['Camera and USB barcode scanning straight into the bill', 'Hold and park bills during busy hours', 'F2 and F8 desktop shortcuts for quick billing', 'Offline-first billing that syncs when the connection returns'] },
      { icon: ShoppingBasket, title: 'Loose goods & unit billing', features: ['Unit column on every line for piece, kg, litre or pack sales', 'Compact A5 kirana receipt with an MRP savings summary', 'Rate, discount and GST per line with CGST/SGST or IGST totals'] },
      { icon: Boxes, title: 'Stock, MRP & expiry', features: ['MRP and selling price kept separately on every product', 'Batch numbers and expiry dates on dated grocery stock', 'Low-stock and expiry alerts in Smart Alerts'] },
      { icon: Users, title: 'Customer khata', features: ['Running customer khata with balance due (udhaar) on bills', 'WhatsApp payment reminders for pending dues', 'Amount received and balance tracked per invoice'] },
    ],
  },
  {
    name: 'Electronics & Mobile',
    summary: 'Record IMEI and serial numbers, warranty periods and purchase details for every device you buy and sell.',
    sections: [
      { icon: Smartphone, title: 'Device identity', features: ['IMEI or serial number captured per item on the bill', 'Serial and IMEI column on the electronics invoice', 'Model, barcode and SKU kept with each product'] },
      { icon: ShieldCheck, title: 'Warranty tracking', features: ['Warranty period recorded per item and printed on the invoice', 'Electronics invoice note to keep for warranty and service claims', 'Warranty shown in the item row for quick reference'] },
      { icon: Receipt, title: 'Electronics invoice', features: ['A4 device and warranty record layout with GST totals', 'Tax mode, discounts and delivery charges per bill', 'Credit and debit returns for devices sent back'] },
      { icon: Boxes, title: 'Stock & purchases', features: ['Purchase bill entry that updates stock', 'Bulk Excel/CSV import of purchase bills into stock', 'Low-stock alerts for fast-moving accessories'] },
    ],
  },
  {
    name: 'Garments & Footwear',
    summary: 'Organise products by size and colour, bill with size and colour columns, and show customers what they saved against MRP.',
    sections: [
      { icon: Shirt, title: 'Size & colour variants', features: ['Size and colour recorded per product in stock', 'Size and colour columns on the garment invoice', 'Item rows keep their size and colour on every bill'] },
      { icon: Barcode, title: 'Barcode checkout', features: ['Scan barcode tags at the counter to add items', 'Search by name, SKU or category when a tag is missing', 'Camera or USB scanner input supported'] },
      { icon: Receipt, title: 'Apparel invoice', features: ['Garment A4 layout with a "You saved" summary against MRP', 'Discount percentage per line and an extra discount on the bill', 'Credit notes for returns'] },
      { icon: Tags, title: 'Stock & reorder', features: ['Low-stock alerts for every product row', 'Bulk Excel/CSV import of the product catalogue', 'Daily closing report shared on WhatsApp'] },
    ],
  },
  {
    name: 'Hardware, Cosmetics & Wholesale',
    summary: 'Flexible product catalogues, party ledgers, quotations and bulk purchase workflows for distributors and wholesale trade.',
    sections: [
      { icon: Boxes, title: 'Product catalogue', features: ['Flexible product fields, units and pack sizes', 'Bulk Excel/CSV import for large catalogues', 'Low-stock alerts on every product'] },
      { icon: Users, title: 'Party ledgers', features: ['Party-wise customer and supplier ledgers', 'Customer khata with balance due tracking', 'WhatsApp sharing of ledgers with PDF export'] },
      { icon: Truck, title: 'Bulk purchases & quotes', features: ['Purchase bill entry that updates stock', 'Quotations and estimates ready to convert into bills', 'B2B bills with the Classic GST template'] },
    ],
  },
];

export const COMMON_FEATURE_SECTIONS = [
  { icon: BarChart3, title: 'CA-ready accounting', features: ['Profit & Loss and Balance Sheet reports', 'Party-wise ledgers with PDF export and WhatsApp sharing', 'GSTR-1, HSN summary and GSTR-3B summary', 'Cashbook, expenses, quotations and credit/debit returns'] },
  { icon: Store, title: 'Multi-shop & operations', features: ['Multi-shop switcher and staff roles with permissions', 'Online storefront and delivery tracking', 'Staff attendance and payroll', 'One-click bulk Excel/CSV import'] },
];
