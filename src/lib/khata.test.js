import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceByParty, indianWhatsAppNumber } from './khata.js';

test('customer and supplier balances net debits and credits by party', () => {
  const transactions = [
    { customerId: 'a', type: 'DEBIT', amount: 100 },
    { customerId: 'a', type: 'CREDIT', amount: 35 },
    { customerId: 'b', type: 'DEBIT', amount: '20' },
    { customerId: 'b', type: 'OTHER', amount: 999 },
    { customerId: 'b', type: 'DEBIT', amount: 'invalid' },
  ];
  assert.deepEqual([...balanceByParty(transactions, 'customerId')], [['a', 65], ['b', 20]]);
  assert.equal(balanceByParty([{ supplierId: 's', type: 'DEBIT', amount: 80 }, { supplierId: 's', type: 'CREDIT', amount: 90 }], 'supplierId').get('s'), -10);
});

test('WhatsApp numbers accept Indian mobile numbers only', () => {
  assert.equal(indianWhatsAppNumber('98765 43210'), '919876543210');
  assert.equal(indianWhatsAppNumber('+91 98765 43210'), '919876543210');
  assert.equal(indianWhatsAppNumber('+1 1234567890'), '');
  assert.equal(indianWhatsAppNumber(''), '');
});
