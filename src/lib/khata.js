export function balanceByParty(transactions, field) {
  const balances = new Map();
  transactions.forEach((transaction) => {
    const amount = Number(transaction.amount);
    if (!transaction[field] || !Number.isFinite(amount) || !['DEBIT', 'CREDIT'].includes(transaction.type)) return;
    balances.set(transaction[field], (balances.get(transaction[field]) || 0) + (transaction.type === 'DEBIT' ? amount : -amount));
  });
  return balances;
}

export function indianWhatsAppNumber(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits.length === 12 && digits.startsWith('91') ? digits : '';
}
