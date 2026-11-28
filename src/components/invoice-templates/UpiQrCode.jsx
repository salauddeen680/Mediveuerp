import React, { useEffect, useState } from 'react';

export default function UpiQrCode({ store, amount, invoiceNumber }) {
  const [source, setSource] = useState('');
  const upiId = String(store?.upiId || '').trim();

  useEffect(() => {
    let current = true;
    if (!upiId) {
      setSource('');
      return () => { current = false; };
    }

    const paymentUrl = new URLSearchParams({
      pa: upiId,
      pn: store?.upiPayeeName || store?.storeName || 'Store',
      am: Number(amount || 0).toFixed(2),
      cu: 'INR',
      tn: invoiceNumber || 'Invoice',
    });

    import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(`upi://pay?${paymentUrl.toString()}`, {
      width: 256,
      margin: 2,
      errorCorrectionLevel: 'M',
    })).then((dataUrl) => {
      if (current) setSource(dataUrl);
    }).catch(() => {
      if (current) setSource('');
    });

    return () => { current = false; };
  }, [upiId, store?.storeName, amount, invoiceNumber]);

  if (!upiId || !source) return null;

  return (
    <div className="invoice-qr shrink-0 text-center text-[8px] text-gray-600">
      <img src={source} width="96" height="96" alt={`UPI payment QR code for ${store?.storeName || 'the store'}`} className="mx-auto block h-16 w-16" />
      <div className="mt-0.5 font-semibold">Scan to pay</div>
      <div className="font-semibold text-gray-800">{upiId}</div>
    </div>
  );
}
