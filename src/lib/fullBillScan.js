const text = (value, max = 160) => String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const number = (value, { min = 0, max = 1_000_000 } = {}) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : 0;
};

export function normalizeFullBillScan(input = {}) {
  const items = Array.isArray(input.items) ? input.items.slice(0, 100) : [];
  return {
    partyName: text(input.partyName, 160),
    partyPhone: text(input.partyPhone, 32),
    partyGstin: text(input.partyGstin, 32).toUpperCase(),
    partyAddress: text(input.partyAddress, 400),
    invoiceDate: text(input.invoiceDate, 20),
    items: items.map((item = {}) => ({
      name: text(item.name, 160),
      pack: text(item.pack, 80),
      batchNo: text(item.batchNo, 80),
      expiryDate: text(item.expiryDate, 20),
      qty: number(item.qty, { max: 99_999 }),
      rate: number(item.rate),
      mrp: number(item.mrp),
      gstPercent: number(item.gstPercent, { max: 100 }),
    })).filter((item) => item.name),
  };
}
