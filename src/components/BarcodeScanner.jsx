import React, { useEffect, useId, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Camera, CameraOff, Flashlight, FlashlightOff, ImagePlus, X } from 'lucide-react';

const FORMATS = [
  'EAN_13', 'EAN_8', 'UPC_A', 'CODE_128', 'CODE_39', 'QR_CODE',
  'AZTEC', 'CODABAR', 'CODE_93', 'DATA_MATRIX', 'ITF', 'MAXICODE',
  'PDF_417', 'RSS_14', 'RSS_EXPANDED', 'UPC_E', 'UPC_EAN_EXTENSION',
];

function notifySuccessfulScan() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      const audio = new AudioContextClass();
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = 740;
      gain.gain.setValueAtTime(0.045, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.12);
      oscillator.onended = () => audio.close();
    }
  } catch {}
  if (typeof navigator.vibrate === 'function') navigator.vibrate(70);
}

export default function BarcodeScanner({ onScan, buttonLabel = 'Scan', className = '' }) {
  const readerId = `barcode-reader-${useId().replaceAll(':', '')}`;
  const captureInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const onScanRef = useRef(onScan);
  const scannerRef = useRef(null);
  const lastScanRef = useRef({ value: '', at: 0 });
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraSession, setCameraSession] = useState(0);

  useEffect(() => { onScanRef.current = onScan; }, [onScan]);

  useEffect(() => {
    const onHardwareBack = (event) => {
      if (active) {
        event.preventDefault();
        setActive(false);
      }
    };
    window.addEventListener('mediveu:back', onHardwareBack);
    return () => window.removeEventListener('mediveu:back', onHardwareBack);
  }, [active]);

  useEffect(() => {
    if (!active) return undefined;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setActive(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [active]);

  useEffect(() => {
    if (!active) return undefined;
    let disposed = false;
    let scanner;

    const start = async () => {
      setStarting(true);
      setError('');
      setTorchAvailable(false);
      setTorchOn(false);
      try {
        if (Capacitor.isNativePlatform()) {
          const permission = await CapacitorCamera.requestPermissions({ permissions: ['camera'] });
          if (permission.camera !== 'granted') {
            const denied = new Error('Camera permission was denied. Allow camera access in Android app settings or browser permissions, then try again.');
            denied.name = 'NotAllowedError';
            throw denied;
          }
        }
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('CAMERA_UNAVAILABLE');
        let permissionStream;
        try {
          permissionStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch {
          permissionStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        const cameraId = permissionStream.getVideoTracks()[0]?.getSettings?.().deviceId;
        permissionStream.getTracks().forEach((track) => track.stop());
        if (disposed) return;

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (disposed) return;
        const formatsToSupport = FORMATS
          .map((name) => Html5QrcodeSupportedFormats[name])
          .filter((format) => format !== undefined);
        scanner = new Html5Qrcode(readerId, { verbose: false, formatsToSupport });
        scannerRef.current = scanner;
        await scanner.start(
          cameraId || { facingMode: 'environment' },
          { fps: 12, qrbox: (viewWidth, viewHeight) => ({ width: Math.min(360, viewWidth * 0.86), height: Math.min(180, viewHeight * 0.52) }) },
          (decodedText) => {
            if (disposed) return;
            const value = String(decodedText || '').trim();
            const now = Date.now();
            if (!value || (lastScanRef.current.value === value && now - lastScanRef.current.at < 1200)) return;
            lastScanRef.current = { value, at: now };
            notifySuccessfulScan();
            onScanRef.current?.(value);
            setActive(false);
          },
          () => {},
        );

        try {
          await scanner.applyVideoConstraints({ advanced: [{ focusMode: 'continuous' }] });
        } catch {
          // Continuous focus is not supported by every camera implementation.
        }
        try {
          setTorchAvailable(Boolean(scanner.getRunningTrackCapabilities?.()?.torch));
        } catch {
          setTorchAvailable(false);
        }
        if (disposed && scanner.isScanning) await scanner.stop();
      } catch (cameraError) {
        if (scanner) {
          try { scanner.clear(); } catch {}
        }
        if (!disposed) {
          const denied = cameraError?.name === 'NotAllowedError' || cameraError?.name === 'PermissionDeniedError';
          setError(denied
            ? 'Camera permission was denied. Allow camera access in Android app settings or browser permissions, then try again.'
            : 'Camera unavailable. Check camera permission or use a USB/Bluetooth barcode reader.');
        }
      } finally {
        if (!disposed) setStarting(false);
      }
    };

    start();
    return () => {
      disposed = true;
      scannerRef.current = null;
      if (scanner?.isScanning) {
        scanner.stop().catch(() => {}).finally(() => {
          try { scanner.clear(); } catch {}
        });
      } else if (scanner) {
        try { scanner.clear(); } catch {}
      }
    };
  }, [active, cameraSession, readerId]);

  const toggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) {
      setError('The flashlight is unavailable until the camera starts.');
      return;
    }
    if (!torchAvailable) {
      setError('This camera does not support a flashlight.');
      return;
    }
    const next = !torchOn;
    try {
      const track = scanner.getRunningTrack?.();
      if (track?.applyConstraints) {
        await track.applyConstraints({ advanced: [{ torch: next }] });
      } else {
        await scanner.applyVideoConstraints({ advanced: [{ torch: next }] });
      }
      setTorchOn(next);
      setError('');
    } catch {
      setError('This camera could not change the flashlight setting.');
    }
  };

  const scanPhotoFile = async (file) => {
    if (!file) return;
    const scanner = scannerRef.current;
    if (scanner?.isScanning) {
      try { await scanner.stop(); } catch {}
    }
    scannerRef.current = null;
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const value = String(await Html5Qrcode.scanFile(file, true) || '').trim();
      if (!value) throw new Error('No barcode was found. Try a closer, well-lit photo.');
      notifySuccessfulScan();
      onScanRef.current?.(value);
      setActive(false);
    } catch (photoError) {
      if (!photoError?.message?.toLowerCase().includes('cancel')) {
        setError(photoError?.message || 'The photo could not be scanned. Try another photo or continue with live scanning.');
      }
      setCameraSession((session) => session + 1);
    }
  };

  const capturePhotoToScan = async () => {
    if (!Capacitor.isNativePlatform()) {
      captureInputRef.current?.click();
      return;
    }
    const scanner = scannerRef.current;
    if (scanner?.isScanning) {
      try { await scanner.stop(); } catch {}
    }
    scannerRef.current = null;
    try {
      const permission = await CapacitorCamera.requestPermissions({ permissions: ['camera'] });
      if (permission.camera !== 'granted') throw new Error('Camera access is blocked. Allow it in Android settings, or choose a photo from the gallery.');
      const photo = await CapacitorCamera.getPhoto({ quality: 90, allowEditing: false, resultType: CameraResultType.Uri, source: CameraSource.Camera });
      const response = await fetch(photo.webPath);
      if (!response.ok) throw new Error('The captured photo could not be loaded.');
      const imageFile = new File([await response.blob()], `barcode-${Date.now()}.jpg`, { type: 'image/jpeg' });
      await scanPhotoFile(imageFile);
    } catch (photoError) {
      if (!photoError?.message?.toLowerCase().includes('cancel')) {
        setError(photoError?.message || 'Camera unavailable. Use the phone camera picker or choose a gallery photo.');
      }
      setCameraSession((session) => session + 1);
    }
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => { setError(''); setActive(true); }}
        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.09] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky"
        aria-expanded={active}
        aria-controls={readerId}
      >
        <Camera size={16} aria-hidden="true" /> {buttonLabel}
      </button>
      {active && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6" style={{ paddingTop: 'max(.75rem, var(--safe-area-inset-top, env(safe-area-inset-top, 0px)))', paddingBottom: 'max(.75rem, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))' }}>
          <button type="button" className="absolute inset-0 bg-black/75" onClick={() => setActive(false)} aria-label="Close barcode scanner" />
          <section className="relative z-10 flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby={`${readerId}-title`}>
            <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div>
                <h2 id={`${readerId}-title`} className="text-sm font-bold text-white">Barcode scanner</h2>
                <p className="mt-0.5 text-xs text-slate-400">Rear camera · EAN, UPC, Code 39/128 and QR</p>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={toggleTorch} aria-pressed={torchOn} aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white">
                  {torchOn ? <FlashlightOff size={18} /> : <Flashlight size={18} />}
                </button>
                <button type="button" onClick={() => setActive(false)} aria-label="Close scanner" className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"><X size={18} /></button>
              </div>
            </header>
            <div className="min-h-0 overflow-y-auto p-3 sm:p-4">
              <div id={readerId} className="min-h-56 w-full overflow-hidden rounded-xl bg-black" aria-label="Rear camera barcode preview" />
              <p className="px-1 pt-3 text-center text-xs text-slate-300" role="status" aria-live="polite">
                {starting ? 'Requesting camera permission and starting camera…' : 'Center a barcode in the frame. Scanned items are added to the bill immediately.'}
              </p>
              {error && <p className="mt-2 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-100" role="alert">{error}</p>}
            </div>
            <footer className="flex flex-col gap-2 border-t border-white/10 p-3 sm:flex-row">
              <button type="button" onClick={capturePhotoToScan} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-brand-sky px-4 text-sm font-semibold text-slate-950 hover:brightness-110">
                <Camera size={16} aria-hidden="true" /> Capture Photo (Phone Camera)
              </button>
              <button type="button" onClick={() => galleryInputRef.current?.click()} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 px-4 text-sm font-semibold text-white hover:bg-white/[0.08]">
                <ImagePlus size={16} aria-hidden="true" /> Choose from Gallery
              </button>
              <button type="button" onClick={() => setActive(false)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-white/[0.07] px-4 text-sm font-semibold text-white hover:bg-white/[0.12]">
                <CameraOff size={16} aria-hidden="true" /> Stop scanner
              </button>
              <input ref={captureInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void scanPhotoFile(file); }} />
              <input ref={galleryInputRef} type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void scanPhotoFile(file); }} />
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
