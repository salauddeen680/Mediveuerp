const cleanText = (value, max = 180) => String(value ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max);

export function normalizeMrp(value) {
  if (value == null || value === '') return null;
  const cleaned = String(value).replace(/[₹,\s]/g, '').replace(/^(?:mrp|rs\.?)/i, '');
  const number = Number(cleaned);
  return Number.isFinite(number) && number >= 0 && number <= 10_000_000 ? Math.round(number * 100) / 100 : null;
}

export function normalizeExpiry(value) {
  const raw = cleanText(value, 24);
  if (!raw) return '';
  const fullDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (fullDate) {
    const [, year, month, day] = fullDate;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return date.toISOString().slice(0, 10) === raw ? raw : '';
  }
  const parts = raw.match(/^(\d{1,2})\s*[/.\-]\s*(\d{2}|\d{4})$/);
  if (!parts) return '';
  const month = Number(parts[1]);
  const yearText = parts[2];
  const year = Number(yearText.length === 2 ? `20${yearText}` : yearText);
  if (month < 1 || month > 12 || year < 2000 || year > 2200) return '';
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function normalizePackScan(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const confidenceValue = Number(source.confidence);
  return {
    name: cleanText(source.name || source.productName || source.medicineName),
    mrp: normalizeMrp(source.mrp),
    batchNo: cleanText(source.batchNo || source.batch || source.batchNumber, 80).toUpperCase(),
    expiryDate: normalizeExpiry(source.expiryDate || source.expiry),
    saltComposition: cleanText(source.saltComposition || source.composition || source.salt, 300),
    packSize: cleanText(source.packSize, 80),
    confidence: Number.isFinite(confidenceValue) ? Math.min(1, Math.max(0, confidenceValue)) : 0,
  };
}

const normalizeWords = (value) => cleanText(value, 300).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/(\d)(mg|mcg|g|ml|l|iu)\b/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ').trim();
const tokenScore = (left, right) => {
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.86;
  const a = new Set(left.split(' '));
  const b = new Set(right.split(' '));
  const overlap = [...a].filter((token) => b.has(token)).length;
  return overlap ? (2 * overlap) / (a.size + b.size) : 0;
};

export function matchPackScan(raw, inventory = [], masterCatalog = []) {
  const scan = normalizePackScan(raw);
  const ranked = inventory.map((item) => {
    const nameScore = tokenScore(normalizeWords(scan.name), normalizeWords(item?.name));
    const saltScore = tokenScore(normalizeWords(scan.saltComposition), normalizeWords(item?.composition || item?.salt));
    const score = Math.max(nameScore, saltScore * 0.92, (nameScore * 0.7) + (saltScore * 0.3));
    return { item, score };
  }).filter(({ score }) => score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 5);
  const catalogMatches = masterCatalog.map((item) => ({ item, score: tokenScore(normalizeWords(scan.name), normalizeWords(item?.name || item?.productName)) }))
    .filter(({ score }) => score >= 0.45).sort((a, b) => b.score - a.score).slice(0, 5);
  return { scan, matches: ranked, catalogMatches, isExisting: ranked.length > 0 };
}
