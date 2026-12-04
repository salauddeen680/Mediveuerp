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

export async function printWithWebBluetooth(bytes, device = null) {
  if (!navigator.bluetooth) throw new Error('Web Bluetooth is not supported in this browser.');
  const printer = device || await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [0x18f0] });
  const server = printer.gatt?.connected ? printer.gatt : await printer.gatt?.connect();
  if (!server) throw new Error('The selected printer does not expose a writable GATT service.');
  const services = await server.getPrimaryServices();
  for (const service of services) {
    for (const characteristic of await service.getCharacteristics()) {
      if (characteristic.properties.write || characteristic.properties.writeWithoutResponse) {
        const size = 180;
        for (let offset = 0; offset < bytes.length; offset += size) {
          await characteristic.writeValue(bytes.slice(offset, offset + size));
        }
        return printer;
      }
    }
  }
  throw new Error('No writable Bluetooth characteristic was found.');
}
