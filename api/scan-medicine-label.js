import { authenticate, handleCors, handleError, method, recordStoreUsage, respond } from '../server/billing.js';
import { generateGeminiJson } from '../server/gemini.js';

const schema = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' }, manufacturer: { type: 'STRING' }, barcode: { type: 'STRING' }, packSize: { type: 'STRING' },
    composition: { type: 'STRING' }, mrp: { type: 'NUMBER' }, batch: { type: 'STRING' }, mfgDate: { type: 'STRING', description: 'MM/YYYY when visible.' },
    expiryDate: { type: 'STRING', description: 'MM/YYYY when visible.' }, hsn: { type: 'STRING' },
  },
  required: ['name', 'manufacturer', 'barcode', 'packSize', 'composition', 'mrp', 'batch', 'mfgDate', 'expiryDate', 'hsn'],
};

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    const uid = await authenticate(req);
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
      name: String(parsed.name || parsed.productName || parsed.medicineName || '').trim().slice(0, 160), manufacturer: String(parsed.manufacturer || parsed.company || '').trim().slice(0, 160), barcode: String(parsed.barcode || parsed.gtin || parsed.ean || parsed.upc || '').replace(/\s/g, '').slice(0, 32),
      packSize: String(parsed.packSize || '').slice(0, 80), composition: String(parsed.composition || '').slice(0, 300), mrp: Number(parsed.mrp) || 0,
      batch: String(parsed.batch || '').slice(0, 80), mfgDate: String(parsed.mfgDate || '').slice(0, 10), expiryDate: String(parsed.expiryDate || '').slice(0, 10), hsn: String(parsed.hsn || '').slice(0, 32),
    });
  } catch (error) {
    if (error?.statusCode || String(error?.code || '').startsWith('auth/')) return handleError(res, error);
    console.error('Medicine label scan failed.', { code: error?.code, message: error?.message });
    return respond(res, 500, { error: 'The medicine label scan failed unexpectedly. Try again.' });
  }
}
