import { authenticate, handleCors, handleError, method, recordStoreUsage, requireStoreAccess, respond } from '../server/billing.js';
import { generateGeminiJson } from '../server/gemini.js';

const schema = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' }, productName: { type: 'STRING' }, medicineName: { type: 'STRING' }, manufacturer: { type: 'STRING' }, brand: { type: 'STRING' }, company: { type: 'STRING' }, category: { type: 'STRING' }, unit: { type: 'STRING' }, barcode: { type: 'STRING' }, gtin: { type: 'STRING' }, ean: { type: 'STRING' }, upc: { type: 'STRING' }, packSize: { type: 'STRING' },
    composition: { type: 'STRING' }, salt: { type: 'STRING' }, mrp: { type: 'NUMBER' }, sellingPrice: { type: 'NUMBER' }, price: { type: 'NUMBER' }, rate: { type: 'NUMBER' }, purchaseRate: { type: 'NUMBER' }, gstPercent: { type: 'NUMBER' }, gst: { type: 'NUMBER' }, batch: { type: 'STRING' }, batchNumber: { type: 'STRING' }, mfgDate: { type: 'STRING', description: 'MM/YYYY when visible.' }, manufactureDate: { type: 'STRING', description: 'MM/YYYY when visible.' },
    expiryDate: { type: 'STRING', description: 'MM/YYYY when visible.' }, expiry: { type: 'STRING' }, hsn: { type: 'STRING' }, hsnCode: { type: 'STRING' },
  },
  required: ['name', 'manufacturer', 'barcode', 'packSize', 'composition', 'mrp', 'batch', 'mfgDate', 'expiryDate', 'hsn'],
};

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method === 'GET' || (req.method === 'POST' && req.body?.action === 'barcode-lookup')) {
    try {
      const uid = await authenticate(req);
      await requireStoreAccess(uid);
      const barcode = String(req.query?.barcode || req.body?.barcode || '').replace(/\D/g, '');
      if (!/^\d{8,14}$/.test(barcode)) return respond(res, 400, { error: 'Enter a valid product barcode.' });
      for (const host of ['https://in.openfoodfacts.org', 'https://world.openfoodfacts.org']) {
        let response;
        try {
          response = await fetch(`${host}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,quantity,categories,product_quantity_unit,brands_tags`, { signal: AbortSignal.timeout(5000) });
        } catch {
          continue;
        }
        if (!response.ok) continue;
        const payload = await response.json().catch(() => null);
        const product = payload?.status === 1 ? payload.product : null;
        if (!product) continue;
        const name = String(product.product_name || product.product_name_en || '').trim();
        const brand = String(product.brands || '').split(',')[0].trim();
        return respond(res, 200, { found: Boolean(name), product: {
          name,
          brand,
          manufacturer: brand,
          category: String(product.categories || '').split(',')[0].trim(),
          packSize: String(product.quantity || '').trim(),
          unit: String(product.product_quantity_unit || 'piece').trim(),
          barcode,
        } });
      }
      return respond(res, 200, { found: false });
    } catch (error) {
      if (error?.statusCode || String(error?.code || '').startsWith('auth/')) return handleError(res, error);
      return respond(res, 502, { error: 'Barcode lookup is temporarily unavailable.' });
    }
  }
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
    await requireStoreAccess(uid);
    if (!process.env.GEMINI_API_KEY) return respond(res, 503, { error: 'Medicine label scanning is not configured. Ask your administrator to add GEMINI_API_KEY.' });
    const { fileData, mimeType } = req.body || {};
    if (typeof fileData !== 'string' || !fileData || fileData.length > 1_700_000) return respond(res, 400, { error: 'Choose a clear photo smaller than 1.2 MB.' });
    if (mimeType !== 'image/jpeg') return respond(res, 400, { error: 'The label photo could not be prepared. Select another image.' });
    const parsed = await generateGeminiJson({
      apiKey: process.env.GEMINI_API_KEY,
      contents: [{ role: 'user', parts: [
        { text: 'Read this Indian medicine pack or label. Extract only printed facts, never guess. Return barcode digits exactly when legible, dates as MM/YYYY, and numeric MRP without currency symbols. Leave unreadable fields empty; use 0 only when MRP is unreadable.' },
        { inlineData: { mimeType: 'image/jpeg', data: fileData } },
      ] }],
      schema,
    });
    await recordStoreUsage(uid, 'labelScans');
    return respond(res, 200, {
      name: String(parsed.name || parsed.productName || parsed.medicineName || '').trim().slice(0, 160), manufacturer: String(parsed.manufacturer || parsed.brand || parsed.company || '').trim().slice(0, 160), barcode: String(parsed.barcode || parsed.gtin || parsed.ean || parsed.upc || '').replace(/\s/g, '').slice(0, 32),
      brand: String(parsed.brand || '').slice(0, 160), category: String(parsed.category || '').slice(0, 100), unit: String(parsed.unit || '').slice(0, 40),
      packSize: String(parsed.packSize || '').slice(0, 80), composition: String(parsed.composition || parsed.salt || '').slice(0, 300), mrp: Number(parsed.mrp) || 0,
      rate: Number(parsed.rate ?? parsed.purchaseRate) || 0, sellingPrice: Number(parsed.sellingPrice ?? parsed.price) || 0, gstPercent: Number(parsed.gstPercent ?? parsed.gst) || 0,
      batch: String(parsed.batch || parsed.batchNumber || '').slice(0, 80), mfgDate: String(parsed.mfgDate || parsed.manufactureDate || '').slice(0, 10), expiryDate: String(parsed.expiryDate || parsed.expiry || '').slice(0, 10), hsn: String(parsed.hsn || parsed.hsnCode || '').slice(0, 32),
    });
  } catch (error) {
    if (error?.statusCode || String(error?.code || '').startsWith('auth/')) return handleError(res, error);
    console.error('Medicine label scan failed.', { code: error?.code, message: error?.message });
    return respond(res, 500, { error: 'The medicine label scan failed unexpectedly. Try again.' });
  }
}
