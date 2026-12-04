const numeric = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const expiryTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? Number.POSITIVE_INFINITY : date.getTime();
};

export function calculateLooseUnitPrice(packPrice, unitsPerPack, quantity = 1, gstPercent = 0) {
  const size = numeric(unitsPerPack);
  const qty = numeric(quantity);
  if (size <= 0 || qty < 0) throw new Error('Pack size must be positive and quantity cannot be negative.');
  const taxable = Math.round((numeric(packPrice) / size) * qty * 100) / 100;
  const tax = Math.round(taxable * numeric(gstPercent) * 100) / 10000;
  return { taxable, tax, total: Math.round((taxable + tax) * 100) / 100 };
}

export function deductFefoBatches(batches = [], quantity) {
  let remaining = numeric(quantity);
  if (remaining < 0) throw new Error('Quantity cannot be negative.');
  const ordered = batches.map((batch, index) => ({ batch, index }))
    .sort((a, b) => expiryTime(a.batch.expiryDate || a.batch.expiry) - expiryTime(b.batch.expiryDate || b.batch.expiry) || a.index - b.index);
  const next = batches.map((batch) => ({ ...batch }));
  const deductions = [];
  for (const { batch, index } of ordered) {
    if (remaining <= 0) break;
    const available = Math.max(0, numeric(batch.qty));
    const sold = Math.min(available, remaining);
    if (!sold) continue;
    next[index].qty = available - sold;
    remaining -= sold;
    deductions.push({ batchNo: batch.batchNo || '', qty: sold, expiryDate: batch.expiryDate || batch.expiry || '' });
  }
  if (remaining > 0) throw new Error(`Insufficient batch stock: ${remaining} units remain.`);
  return { batches: next, deductions };
}

export function applyBillBatchChanges(batches = [], previousLines = [], nextLines = [], inventoryId) {
  if (!batches.length) return { batches: [], allocations: [] };
  const next = batches.map((batch) => ({ ...batch, qty: numeric(batch.qty) }));
  const allocations = [];
  const stockQuantity = (line) => (numeric(line.qty) + numeric(line.free)) / (line.packType === 'Loose Tablets' && numeric(line.packSize) > 0 ? numeric(line.packSize) : 1);
  for (const line of previousLines) {
    if (line.inventoryId !== inventoryId) continue;
    const sold = line.batchAllocations?.length ? line.batchAllocations : (line.batch ? [{ batchNo: line.batch, qty: stockQuantity(line) }] : []);
    sold.forEach((allocation) => { const batch = next.find((entry) => entry.batchNo === allocation.batchNo); if (batch) batch.qty += numeric(allocation.qty); });
  }
  for (const line of nextLines) {
    if (line.inventoryId !== inventoryId) continue;
    let remaining = stockQuantity(line);
    const lineAllocations = [];
    const preferred = line.batch ? next.find((batch) => batch.batchNo === line.batch) : null;
    if (preferred && remaining > 0) {
      const sold = Math.min(numeric(preferred.qty), remaining);
      preferred.qty -= sold;
      remaining -= sold;
      if (sold) lineAllocations.push({ batchNo: preferred.batchNo, qty: sold, expiryDate: preferred.expiryDate || '' });
    }
    if (remaining > 0) {
      const result = deductFefoBatches(next, remaining);
      next.splice(0, next.length, ...result.batches);
      lineAllocations.push(...result.deductions);
    }
    allocations.push({ lineId: line.id, items: lineAllocations });
  }
  return { batches: next, allocations };
}

export function findSaltSubstitutes(item, inventory = []) {
  const salt = String(item?.salt || item?.composition || '').trim().toLocaleLowerCase();
  if (!salt) return [];
  return inventory.filter((candidate) => candidate.id !== item.id
    && Number(candidate.qty || 0) > 0
    && String(candidate.salt || candidate.composition || '').trim().toLocaleLowerCase() === salt);
}
