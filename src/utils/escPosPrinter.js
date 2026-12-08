const ESC = 0x1b;
const GS = 0x1d;
const encoder = new TextEncoder();
const line = (value = '') => encoder.encode(`${String(value)}\n`);
const concat = (...parts) => {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  parts.forEach((part) => { output.set(part, offset); offset += part.length; });
  return output;
};
const command = (...bytes) => new Uint8Array(bytes);

// Service UUIDs used by common Bluetooth thermal printers (Chinese ESC/POS BLE modules,
// ISSC/Microchip, Nordic-based and Telpo/ESC-POS BLE profiles). Web Bluetooth only exposes
// services that are listed here or in a filter, so the chooser must declare all of them.
const PRINTER_SERVICE_UUIDS = [
  0x18f0,
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];
const BLE_CHUNK_BYTES = 100;

let pairedPrinter = null;
let writeTarget = null;

export function buildEscPosReceipt({ store = {}, invoice = {}, items = [], totals = {}, width = 58, footer = 'Thank you for your business' } = {}) {
  const columns = width === 80 ? 48 : 32;
  const title = String(store.storeName || store.name || 'Store').slice(0, columns);
  const output = [command(ESC, 0x40), command(ESC, 0x61, 1), command(ESC, 0x45, 1), line(title), command(ESC, 0x45, 0), command(ESC, 0x61, 0)];
  if (store.gstin) output.push(line(`GSTIN: ${store.gstin}`));
  output.push(line(`Invoice: ${invoice.invoiceNumber || ''}`), line(`Date: ${invoice.date || ''}`), line('-'.repeat(columns)));
  for (const item of items) {
    const name = String(item.description || item.name || 'Item').slice(0, columns - 10);
    const qty = Number(item.qty || item.quantity || 0);
    const rate = Number(item.rate || item.price || 0);
    output.push(line(name), line(`${qty} x ${rate.toFixed(2)}${' '.repeat(Math.max(1, columns - `${qty} x ${rate.toFixed(2)}`.length - Number(item.amount || rate * qty).toFixed(2).length))}${Number(item.amount || rate * qty).toFixed(2)}`));
  }
  output.push(line('-'.repeat(columns)));
  for (const [label, value] of [['Taxable', totals.taxableValue], ['CGST', totals.cgst], ['SGST', totals.sgst], ['IGST', totals.igst]]) {
    if (Number(value || 0)) output.push(line(`${label}: Rs ${Number(value).toFixed(2)}`));
  }
  output.push(command(ESC, 0x45, 1), line(`TOTAL: Rs ${Number(totals.grandTotal || 0).toFixed(2)}`), command(ESC, 0x45, 0));
  if (store.upiId) output.push(line(`UPI: ${store.upiId}`));
  output.push(command(ESC, 0x61, 1), line(footer), line(''), line(''), command(GS, 0x56, 0));
  return concat(...output);
}

export function rawBtIntent(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `rawbt:base64,${btoa(binary)}`;
}

async function findWritableCharacteristic(device) {
  const server = device.gatt?.connected ? device.gatt : await device.gatt?.connect();
  if (!server) throw new Error('The selected printer does not expose a Bluetooth GATT connection.');
  const services = await server.getPrimaryServices();
  let fallback = null;
  for (const service of services) {
    for (const characteristic of await service.getCharacteristics()) {
      if (characteristic.properties.writeWithoutResponse) return characteristic;
      if (characteristic.properties.write && !fallback) fallback = characteristic;
    }
  }
  if (fallback) return fallback;
  throw new Error('No writable Bluetooth characteristic was found. Pair the printer and choose its Bluetooth device again.');
}

async function resolveWriteTarget(device) {
  if (writeTarget?.device === device && device.gatt?.connected) return writeTarget.characteristic;
  const characteristic = await findWritableCharacteristic(device);
  writeTarget = { device, characteristic };
  device.addEventListener?.('gattserverdisconnected', () => {
    if (writeTarget?.device === device) writeTarget = null;
  }, { once: true });
  return characteristic;
}

// Reuses the last paired printer so a bill does not reopen the Bluetooth chooser each time.
export async function printWithWebBluetooth(bytes, device = null) {
  if (!navigator.bluetooth) throw new Error('Web Bluetooth is not supported in this browser. Use the Android app or a Chromium browser.');
  const printer = device || pairedPrinter || await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: PRINTER_SERVICE_UUIDS,
  });
  const characteristic = await resolveWriteTarget(printer);
  const write = (chunk) => (characteristic.properties.writeWithoutResponse
    ? characteristic.writeValueWithoutResponse(chunk)
    : characteristic.writeValueWithResponse(chunk));
  for (let offset = 0; offset < bytes.length; offset += BLE_CHUNK_BYTES) {
    await write(bytes.slice(offset, offset + BLE_CHUNK_BYTES));
  }
  pairedPrinter = printer;
  return printer;
}
