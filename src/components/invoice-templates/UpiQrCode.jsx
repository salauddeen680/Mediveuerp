import React, { useEffect, useState } from 'react';
import { buildUpiPayload } from '../../lib/phase3';

export default function UpiQrCode({ store, amount, invoiceNumber }) {
  const [source, setSource] = useState('');
  const upiId = String(store?.upiId || '').trim();

  useEffect(() => {
    let current = true;
    const payload = buildUpiPayload({ upiId, payeeName: store?.upiPayeeName || store?.storeName, amount, invoiceNo: invoiceNumber });
    if (!payload) { setSource(''); return () => { current = false; }; }
    import('qrcode').then(({ default: QRCode }) => QRCode.toString(payload, { type: 'svg', width: 256, margin: 2, errorCorrectionLevel: 'H' })).then((svg) => {
      if (current) setSource(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    }).catch(() => { if (current) setSource(''); });
    return () => { current = false; };
  }, [upiId, store?.upiPayeeName, store?.storeName, amount, invoiceNumber]);

  if (!upiId || !source) return null;
  return <div className="invoice-qr shrink-0 text-center text-[8px] text-gray-600"><img src={source} width="96" height="96" alt={`UPI payment QR code for ${store?.storeName || 'the store'}`} className="mx-auto block h-16 w-16" /><div className="mt-0.5 font-semibold">Scan to pay</div><div className="font-semibold text-gray-800">{upiId}</div></div>;
}
