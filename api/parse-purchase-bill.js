import { authenticate, handleCors, handleError, method, recordStoreUsage, requireStoreAccess, respond } from '../server/billing.js';
import { generateGeminiJson } from '../server/gemini.js';
import { normalizeFullBillScan } from '../src/lib/fullBillScan.js';

const fullBillSchema = {
  type: 'OBJECT',
  properties: {
    partyName: { type: 'STRING' }, partyPhone: { type: 'STRING' }, partyGstin: { type: 'STRING' },
    partyAddress: { type: 'STRING' }, invoiceDate: { type: 'STRING', description: 'YYYY-MM-DD when visible.' },
    items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      name: { type: 'STRING' }, pack: { type: 'STRING' }, batchNo: { type: 'STRING' }, expiryDate: { type: 'STRING' },
      qty: { type: 'NUMBER' }, rate: { type: 'NUMBER' }, mrp: { type: 'NUMBER' }, gstPercent: { type: 'NUMBER' },
    }, required: ['name', 'pack', 'batchNo', 'expiryDate', 'qty', 'rate', 'mrp', 'gstPercent'] } },
  },
  required: ['partyName', 'partyPhone', 'partyGstin', 'partyAddress', 'invoiceDate', 'items'],
};

const schema = {
  type: 'OBJECT',
  properties: {
    supplierName: { type: 'STRING' },
    supplierGstin: { type: 'STRING' },
    invoiceNumber: { type: 'STRING' },
    invoiceDate: { type: 'STRING', description: 'Invoice date in YYYY-MM-DD format when possible.' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          sku: { type: 'STRING' },
          category: { type: 'STRING' },
          unit: { type: 'STRING' },
          manufacturer: { type: 'STRING' },
          composition: { type: 'STRING' },
          batch: { type: 'STRING' },
          expiry: { type: 'STRING', description: 'Expiry date in YYYY-MM-DD format when possible.' },
          qty: { type: 'NUMBER' },
          freeQty: { type: 'NUMBER' },
          ptr: { type: 'NUMBER' },
          mrp: { type: 'NUMBER' },
          discountPercent: { type: 'NUMBER' },
          gstPercent: { type: 'NUMBER' },
          hsn: { type: 'STRING' },
          lineTotal: { type: 'NUMBER' },
        },
        required: ['name', 'sku', 'category', 'unit', 'manufacturer', 'composition', 'batch', 'expiry', 'qty', 'freeQty', 'ptr', 'mrp', 'discountPercent', 'gstPercent', 'hsn', 'lineTotal'],
      },
    },
  },
  required: ['supplierName', 'supplierGstin', 'invoiceNumber', 'invoiceDate', 'items'],
};

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    await requireStoreAccess(uid);
    const { fileData, textData, mimeType, fileName } = req.body || {};
    if (!process.env.GEMINI_API_KEY) {
      return respond(res, 503, { error: 'Bill scanning is not configured yet. Ask your administrator to add GEMINI_API_KEY in Vercel project settings.' });
    }
    const hasImagePayload = typeof fileData === 'string' && fileData.length > 0 && fileData.length <= 4_000_000;
    const hasTextPayload = typeof textData === 'string' && textData.trim().length > 0 && textData.length <= 180_000;
    if (!hasImagePayload && !hasTextPayload) return respond(res, 400, { error: 'Choose a smaller bill file or spreadsheet and try again.' });
    const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
    if (hasImagePayload && !supportedTypes.has(mimeType)) return respond(res, 400, { error: 'Upload a JPG, PNG, WebP, or PDF bill.' });

    if (req.body?.action === 'scan_full_bill') {
      if (!hasImagePayload || !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        return respond(res, 400, { error: 'Choose a JPG, PNG, or WebP photo of the entire bill.' });
      }
      const parsedBill = await generateGeminiJson({
        apiKey: process.env.GEMINI_API_KEY,
        contents: [{ role: 'user', parts: [
          { text: `Read the entire photographed printed or handwritten customer invoice, challan, purchase slip, or bill. Extract all visible party details and every item row. Return ONLY the requested structured fields. Do not infer missing information: use empty strings and 0 when unreadable. Normalize dates to YYYY-MM-DD where possible. Keep quantity, rate, MRP and GST as numbers. GST must be between 0 and 100. Preserve item pack, batch and expiry text. Do not include totals or unrelated notes. File: ${String(fileName || '').slice(0, 100)}.` },
          { inlineData: { mimeType, data: fileData } },
        ] }],
        schema: fullBillSchema,
        validate: (value) => Array.isArray(value.items) && value.items.length > 0,
      });
      const normalized = normalizeFullBillScan(parsedBill);
      if (!normalized.items.length) return respond(res, 422, { error: 'No invoice line items could be read. Try a closer, clearer photo.' });
      await recordStoreUsage(uid, 'purchaseBillScans');
      return respond(res, 200, normalized);
    }

    const parsed = await generateGeminiJson({
      apiKey: process.env.GEMINI_API_KEY,
      contents: [{ role: 'user', parts: [
        { text: `${hasTextPayload ? 'Extract supplier details and all medicine line items from this distributor spreadsheet text.' : 'Extract supplier details and every line item from this supplier invoice.'}${fileName ? ` File: ${String(fileName).slice(0, 100)}.` : ''} Return every visible field including product name, SKU/product code, category, unit, manufacturer/company, composition, HSN, batch, expiry, quantities, free quantities, purchase rate, MRP, discount, GST and line totals. Return numbers as numbers, use empty strings or zero when unreadable, normalize dates to YYYY-MM-DD when possible, and do not infer values that are not printed. Spreadsheet cells are tab-separated rows:\n${hasTextPayload ? textData : ''}` },
        ...(hasImagePayload ? [{ inlineData: { mimeType, data: fileData } }] : []),
      ] }],
      schema,
      validate: (value) => Array.isArray(value.items) && value.items.length > 0,
    });
    if (!Array.isArray(parsed.items) || !parsed.items.length) return respond(res, 422, { error: 'No invoice line items could be read. Try a clearer photo or PDF.' });
    await recordStoreUsage(uid, 'purchaseBillScans');
    return respond(res, 200, {
      supplierName: String(parsed.supplierName || '').slice(0, 160),
      supplierGstin: String(parsed.supplierGstin || '').slice(0, 32),
      invoiceNumber: String(parsed.invoiceNumber || '').slice(0, 100),
      invoiceDate: String(parsed.invoiceDate || '').slice(0, 20),
      items: parsed.items.slice(0, 450).map((item) => ({
        name: String(item.name || '').slice(0, 160), sku: String(item.sku || '').slice(0, 80), category: String(item.category || '').slice(0, 100), unit: String(item.unit || '').slice(0, 40),
        manufacturer: String(item.manufacturer || '').slice(0, 160), composition: String(item.composition || '').slice(0, 300),
        batch: String(item.batch || '').slice(0, 80), expiry: String(item.expiry || '').slice(0, 20),
        qty: Number(item.qty) || 0, freeQty: Number(item.freeQty) || 0, ptr: Number(item.ptr) || 0, mrp: Number(item.mrp) || 0,
        discountPercent: Number(item.discountPercent) || 0, gstPercent: Number(item.gstPercent) || 0, hsn: String(item.hsn || '').slice(0, 32), lineTotal: Number(item.lineTotal) || 0,
      })),
    });
  } catch (error) {
    if (error?.statusCode || String(error?.code || '').startsWith('auth/')) return handleError(res, error);
    console.error('Purchase bill parsing failed.', { code: error?.code, message: error?.message });
    return respond(res, 500, { error: 'The bill scan failed unexpectedly. Check the file and try again.' });
  }
}
