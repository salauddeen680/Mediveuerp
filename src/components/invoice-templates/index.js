import {
  ClassicTemplate, PharmaTemplate, ModernTemplate, CorporateTemplate, ElegantTemplate,
  MinimalTemplate, ServiceTemplate, ChallanTemplate, TallyTemplate, ElectronicsTemplate, GarmentsTemplate,
} from './A4Templates';
import { CompactTemplate, Thermal80Template, Thermal58Template, KiranaTemplate, HalfA5Template } from './CompactTemplates';
import { PAPER } from './shared';

export const TEMPLATES = [
  { id: 'pharma', name: 'Pharma Wholesale GST', desc: 'A4 Marg-style GST invoice with batch, expiry, tax slabs and payment details', paper: 'A4', width: PAPER.a4, Component: PharmaTemplate },
  { id: 'classic', name: 'Classic Retail GST (A4)', desc: 'Structured Indian GST invoice with clear tax totals', paper: 'A4', width: PAPER.a4, Component: ClassicTemplate },
  { id: 'modern', name: 'Modern Minimal SaaS', desc: 'Editorial spacing with a contemporary accent header', paper: 'A4', width: PAPER.a4, Component: ModernTemplate },
  { id: 'corporate', name: 'Hardware & Wholesale', desc: 'Structured wholesale ledger for bulk orders', paper: 'A4', width: PAPER.a4, Component: CorporateTemplate },
  { id: 'elegant', name: 'Premium Branded UPI', desc: 'Premium typography with payment-ready footer', paper: 'A4', width: PAPER.a4, Component: ElegantTemplate },
  { id: 'minimal', name: 'Simple Cash Memo', desc: 'Minimal counter bill with clean cash memo heading', paper: 'A4', width: PAPER.a4, Component: MinimalTemplate },
  { id: 'service', name: 'Estimate / Quotation Sheet', desc: 'Elegant quote layout for estimates and proposals', paper: 'A4', width: PAPER.a4, Component: ServiceTemplate },
  { id: 'compact', name: 'Pharma Retail Counter', desc: 'Compact patient, doctor, batch and expiry bill', paper: 'A5', width: PAPER.a5, Component: CompactTemplate },
  { id: 'thermal80', name: 'Thermal POS 80mm', desc: 'High-contrast receipt for counter printers', paper: '80mm', width: PAPER.t80, Component: Thermal80Template },
  { id: 'thermal58', name: 'Thermal Mini 58mm', desc: 'Compact Bluetooth printer slip', paper: '58mm', width: PAPER.t58, Component: Thermal58Template },
  { id: 'tally', name: 'Tally Classic B2B', desc: 'Traditional bordered accounting ledger', paper: 'A4', width: PAPER.a4, Component: TallyTemplate },
  { id: 'half-a5', name: 'Compact Half-A5', desc: 'Paper-saving half-page invoice layout', paper: 'A5', width: PAPER.a5, Component: HalfA5Template },
  { id: 'kirana', name: 'Kirana & Supermarket Pro', desc: 'Retail receipt with MRP savings summary', paper: 'A5', width: PAPER.a5, Component: KiranaTemplate },
  { id: 'electronics', name: 'Electronics & Mobile', desc: 'Business invoice for devices and accessories', paper: 'A4', width: PAPER.a4, Component: ElectronicsTemplate },
  { id: 'garments', name: 'Garments & Footwear', desc: 'Flexible retail invoice for sizes and discounts', paper: 'A4', width: PAPER.a4, Component: GarmentsTemplate },
];

export const ACCENTS = ['#1e5bd6', '#0f9d58', '#0e7490', '#b91c1c', '#7c3aed', '#c2410c', '#111827'];

const LEGACY_CHALLAN = { id: 'challan', name: 'Delivery Challan', desc: 'Goods dispatch note without prices', paper: 'A4', width: PAPER.a4, Component: ChallanTemplate };

export const getTemplate = (id) => id === 'challan' ? LEGACY_CHALLAN : TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
