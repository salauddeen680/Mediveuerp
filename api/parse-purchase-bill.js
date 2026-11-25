import { authenticate, handleCors, handleError, method, respond } from '../server/billing.js';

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
          batch: { type: 'STRING' },
          expiry: { type: 'STRING', description: 'Expiry date in YYYY-MM-DD format when possible.' },
          qty: { type: 'NUMBER' },
          freeQty: { type: 'NUMBER' },
          ptr: { type: 'NUMBER' },
          mrp: { type: 'NUMBER' },
          discountPercent: { type: 'NUMBER' },
          gstPercent: { type: 'NUMBER' },
          hsn: { type: 'STRING' },
        },
        required: ['name', 'batch', 'expiry', 'qty', 'freeQty', 'ptr', 'mrp', 'discountPercent', 'gstPercent', 'hsn'],
      },
    },
  },
  required: ['supplierName', 'supplierGstin', 'invoiceNumber', 'invoiceDate', 'items'],
};

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (!method(req, res, 'POST')) return;
  try {
    await authenticate(req);
    const { fileData, textData, mimeType, fileName } = req.body || {};
    if (!process.env.GEMINI_API_KEY) {
      return respond(res, 503, { error: 'Bill scanning is not configured yet. Ask your administrator to add GEMINI_API_KEY in Vercel project settings.' });
    }
    const hasImagePayload = typeof fileData === 'string' && fileData.length > 0 && fileData.length <= 4_000_000;
    const hasTextPayload = typeof textData === 'string' && textData.trim().length > 0 && textData.length <= 180_000;
    if (!hasImagePayload && !hasTextPayload) return respond(res, 400, { error: 'Choose a smaller bill file or spreadsheet and try again.' });
    const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
    if (hasImagePayload && !supportedTypes.has(mimeType)) return respond(res, 400, { error: 'Upload a JPG, PNG, WebP, or PDF bill.' });

    const model = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').replace(/[^a-zA-Z0-9._-]/g, '');
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [
          { text: `${hasTextPayload ? 'Extract supplier details and all medicine line items from this distributor spreadsheet text.' : 'Extract supplier details and every line item from this pharmacy distributor invoice.'}${fileName ? ` File: ${String(fileName).slice(0, 100)}.` : ''} Return numbers as numbers, use empty strings or zero when unreadable, normalize dates to YYYY-MM-DD when possible, and do not infer values that are not printed. Spreadsheet cells are tab-separated rows:\n${hasTextPayload ? textData : ''}` },
          ...(hasImagePayload ? [{ inlineData: { mimeType, data: fileData } }] : []),
        ] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 },
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const statusCode = response.status === 429 ? 503 : 502;
      return respond(res, statusCode, { error: response.status === 429 ? 'Bill scanning is busy. Please try again shortly.' : 'The bill could not be read. Check the file and try again.' });
    }
    const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
    if (!text) return respond(res, 422, { error: 'No invoice details could be read. Try a clearer photo or PDF.' });
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return respond(res, 422, { error: 'The invoice details could not be interpreted. Try a clearer photo or PDF.' });
    }
    if (!Array.isArray(parsed.items)) return respond(res, 422, { error: 'No invoice line items could be read. Try a clearer photo or PDF.' });
    return respond(res, 200, {
      supplierName: String(parsed.supplierName || '').slice(0, 160),
      supplierGstin: String(parsed.supplierGstin || '').slice(0, 32),
      invoiceNumber: String(parsed.invoiceNumber || '').slice(0, 100),
      invoiceDate: String(parsed.invoiceDate || '').slice(0, 20),
      items: parsed.items.slice(0, 450).map((item) => ({
        name: String(item.name || '').slice(0, 160), batch: String(item.batch || '').slice(0, 80), expiry: String(item.expiry || '').slice(0, 20),
        qty: Number(item.qty) || 0, freeQty: Number(item.freeQty) || 0, ptr: Number(item.ptr) || 0, mrp: Number(item.mrp) || 0,
        discountPercent: Number(item.discountPercent) || 0, gstPercent: Number(item.gstPercent) || 0, hsn: String(item.hsn || '').slice(0, 32),
      })),
    });
  } catch (error) {
    if (error?.statusCode || String(error?.code || '').startsWith('auth/')) return handleError(res, error);
    console.error('Purchase bill parsing failed.', { code: error?.code, message: error?.message });
    return respond(res, 500, { error: 'The bill scan failed unexpectedly. Check the file and try again.' });
  }
}
