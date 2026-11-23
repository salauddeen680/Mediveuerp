import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';

const FORMATS = [
  'AZTEC', 'CODABAR', 'CODE_39', 'CODE_93', 'CODE_128', 'DATA_MATRIX',
  'EAN_8', 'EAN_13', 'ITF', 'MAXICODE', 'PDF_417', 'QR_CODE', 'RSS_14',
  'RSS_EXPANDED', 'UPC_A', 'UPC_E', 'UPC_EAN_EXTENSION',
];

export default function BarcodeScanner({ onScan, buttonLabel = 'Scan', className = '' }) {
  const readerId = `barcode-reader-${useId().replaceAll(':', '')}`;
  const onScanRef = useRef(onScan);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => { onScanRef.current = onScan; }, [onScan]);

  useEffect(() => {
    if (!active) return undefined;
    let disposed = false;
    let handled = false;
    let scanner;

    const start = async () => {
      setStarting(true);
      setError('');
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (disposed) return;
        const formatsToSupport = FORMATS
          .map((name) => Html5QrcodeSupportedFormats[name])
          .filter((format) => format !== undefined);
        scanner = new Html5Qrcode(readerId, { verbose: false, formatsToSupport });
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: (viewWidth, viewHeight) => ({ width: Math.min(360, viewWidth * 0.86), height: Math.min(180, viewHeight * 0.52) }) },
          (decodedText) => {
            if (handled || disposed) return;
            handled = true;
            onScanRef.current?.(decodedText);
            setActive(false);
          },
          () => {},
        );
        if (disposed) {
          await scanner.stop();
          scanner.clear();
        }
      } catch {
        if (scanner) {
          try { scanner.clear(); } catch {}
        }
        if (!disposed) setError('Camera unavailable. Allow camera access or scan with a USB/Bluetooth reader.');
      } finally {
        if (!disposed) setStarting(false);
      }
    };

    start();
    return () => {
      disposed = true;
      if (scanner?.isScanning) {
        scanner.stop().catch(() => {}).finally(() => {
          try { scanner.clear(); } catch {}
        });
      }
    };
  }, [active, readerId]);

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setActive((current) => !current)}
        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.09] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky"
        aria-expanded={active}
        aria-controls={readerId}
      >
        {active ? <CameraOff size={16} aria-hidden="true" /> : <Camera size={16} aria-hidden="true" />}
        {active ? 'Stop' : buttonLabel}
      </button>
      {active && (
        <div className="mt-2 overflow-hidden rounded-xl border border-white/10 bg-black p-2">
          <div id={readerId} className="w-full overflow-hidden rounded-lg" aria-label="Barcode camera scanner" />
          <p className="px-1 pt-2 text-center text-xs text-slate-300" role="status">
            {starting ? 'Starting camera…' : 'Center the barcode in the frame'}
          </p>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-amber-300" role="status">{error}</p>}
    </div>
  );
}
