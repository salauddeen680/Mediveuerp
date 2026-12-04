import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEscPosReceipt, rawBtIntent } from './escPosPrinter.js';

test('ESC/POS builder emits initialization, invoice, totals, and cut commands', () => {
  const bytes = buildEscPosReceipt({ store: { storeName: 'Mediveu', gstin: 'GSTIN-1' }, invoice: { invoiceNumber: 'INV-1' }, items: [{ description: 'Paracetamol', qty: 2, rate: 10 }], totals: { cgst: 1.2, sgst: 1.2, grandTotal: 22.4 } });
  const text = new TextDecoder().decode(bytes);
  assert.equal(bytes[0], 0x1b);
  assert.match(text, /Mediveu/);
  assert.match(text, /INV-1/);
  assert.match(text, /TOTAL: Rs 22\.40/);
  assert.deepEqual([...bytes.slice(-3)], [0x1d, 0x56, 0]);
});

test('RawBT bridge encodes ESC/POS bytes as base64 intent data', () => {
  assert.equal(rawBtIntent(new Uint8Array([65, 66, 67])), 'rawbt:base64,QUJD');
});
