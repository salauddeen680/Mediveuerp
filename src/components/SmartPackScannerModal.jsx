import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera } from '@capacitor/camera';
import { Camera, ImagePlus, Loader2, RotateCcw, ScanLine, X } from 'lucide-react';
import { auth } from '../firebase';
import { getApiUrl } from '../lib/api';
import { normalizePackScan } from '../utils/packScanMatcher.js';

const CROP = { x: 0.08, y: 0.34, width: 0.84, height: 0.32 };

async function toJpegData(source, isVideo = false, fullFrame = false) {
  const width = isVideo ? source.videoWidth : source.naturalWidth;
  const height = isVideo ? source.videoHeight : source.naturalHeight;
  const crop = fullFrame ? { x: 0, y: 0, width: 1, height: 1 } : CROP;
  if (!width || !height) throw new Error('The camera image is not ready yet. Try again.');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1000 / Math.max(width * crop.width, height * crop.height));
  canvas.width = Math.max(1, Math.round(width * crop.width * scale));
  canvas.height = Math.max(1, Math.round(height * crop.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('The camera image could not be prepared.');
  context.drawImage(source, width * crop.x, height * crop.y, width * crop.width, height * crop.height, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.68, 0.54, 0.42, 0.32]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 110_000) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The cropped photo could not be read.'));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
      return dataUrl.split(',')[1] || '';
    }
  }
  throw new Error('The cropped photo is too large. Move closer and try again.');
}

export default function SmartPackScannerModal({ onComplete, onClose, onSkip }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const captureInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const [step, setStep] = useState('mrp_box');
  const [values, setValues] = useState({});
  const [streamReady, setStreamReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fullPack, setFullPack] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    let disposed = false;
    const start = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          const permission = await CapacitorCamera.requestPermissions({ permissions: ['camera'] });
          if (permission.camera !== 'granted') throw new Error('Camera permission is blocked. Use Capture Photo or choose a gallery photo to continue.');
        }
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera preview is unavailable. Use Capture Photo or choose a gallery photo instead.');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (disposed) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); setStreamReady(true); }
      } catch (cameraError) {
        if (!disposed) setError(cameraError?.name === 'NotAllowedError' ? 'Camera permission is blocked. Choose a photo from your gallery to continue.' : cameraError.message || 'Camera unavailable. Choose a photo from your gallery.');
      }
    };
    void start();
    return () => {
      disposed = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      document.body.style.overflow = '';
    };
  }, []);

  const scanCrop = async (source, isVideo) => {
    setBusy(true); setError('');
    try {
      const imageData = await toJpegData(source, isVideo, fullPack);
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again and retry.');
      let response;
      try {
        response = await fetch(getApiUrl('/api/scan-medicine-label'), {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action: 'scan_pack', step: fullPack ? 'full_pack' : step, imageData, mimeType: 'image/jpeg' }),
        });
      } catch { throw new Error('Could not reach pack scanning. Check your connection and try again.'); }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The pack could not be scanned. Try again.');
      const normalized = normalizePackScan(result);
      if (fullPack) { onComplete?.(normalized); return; }
      const merged = { ...values, ...Object.fromEntries(Object.entries(normalized).filter(([, value]) => value !== '' && value !== null && value !== 0)) };
      setValues(merged);
      if (step === 'mrp_box') setStep('name_box');
      else onComplete?.(normalizePackScan(merged));
    } catch (scanError) { setError(scanError.message || 'Pack scan failed. Enter the details manually.'); }
    finally { setBusy(false); }
  };

  const handleFile = async (file) => {
    if (!file) return;
    const imageUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = imageUrl;
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('This photo could not be opened. Choose a JPG or PNG.')); });
      await scanCrop(image, false);
    } catch (fileError) { setError(fileError.message || 'Could not read this photo.'); }
    finally { URL.revokeObjectURL(imageUrl); }
  };

  const title = fullPack ? 'Align the whole medicine pack' : step === 'mrp_box' ? 'Align MRP / Batch / Expiry Box' : 'Now Align Product / Medicine Name';
  return <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 p-3" style={{ paddingTop: 'max(.75rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(.75rem, env(safe-area-inset-bottom, 0px))' }}>
    <button type="button" aria-label="Close pack scanner" className="absolute inset-0" onClick={onClose} />
    <section className="relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="smart-pack-title">
      <header className="flex items-center justify-between gap-3 border-b border-white/10 p-4"><div><h2 id="smart-pack-title" className="text-sm font-bold">Smart Pack Scanner</h2><p className="mt-1 text-xs text-slate-400">{fullPack ? 'One photo for name, MRP and pack details' : step === 'mrp_box' ? 'Step 1 of 2 · back of pack' : 'Step 2 of 2 · front of pack'}</p></div><button type="button" onClick={onClose} aria-label="Close scanner" className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><X size={18} /></button></header>
      {(values.mrp != null || values.batchNo || values.expiryDate) && <div className="flex flex-wrap gap-2 border-b border-white/10 px-4 py-3" aria-live="polite">{values.mrp != null && <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-200">MRP ₹{values.mrp}</span>}{values.batchNo && <span className="rounded-full bg-sky-400/15 px-3 py-1 text-xs font-semibold text-sky-200">Batch {values.batchNo}</span>}{values.expiryDate && <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-100">Exp {values.expiryDate}</span>}</div>}
      <div className="min-h-0 overflow-y-auto p-4"><div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-black"><video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" aria-label="Rear camera preview" />{!streamReady && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-slate-300"><Camera size={24} /><span>{error || 'Starting rear camera…'}</span></div>}<div className={`pointer-events-none absolute rounded-lg border-2 border-emerald-300 ${fullPack ? 'inset-3 shadow-[0_0_0_999px_rgba(0,0,0,0.08)]' : 'left-[8%] top-[34%] h-[32%] w-[84%] shadow-[0_0_0_999px_rgba(0,0,0,0.48)]'}`} /><div className="absolute inset-x-0 bottom-2 text-center text-xs font-semibold text-white drop-shadow">{title}</div></div>
        {error && <p className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs text-amber-100" role="alert">{error}</p>}
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={fullPack} onChange={(event) => setFullPack(event.target.checked)} /> Single Full-Pack Scan</label>
        <div className="mt-3 flex flex-wrap gap-2" aria-live="polite">{values.name && <span className="rounded-full bg-white/10 px-3 py-1 text-xs">{values.name}</span>}{values.saltComposition && <span className="rounded-full bg-white/10 px-3 py-1 text-xs">{values.saltComposition}</span>}{values.packSize && <span className="rounded-full bg-white/10 px-3 py-1 text-xs">{values.packSize}</span>}</div>
      </div>
      <footer className="flex flex-col gap-2 border-t border-white/10 p-3"><button type="button" disabled={busy || !streamReady} onClick={() => videoRef.current && scanCrop(videoRef.current, true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <ScanLine size={16} />}{busy ? 'Reading pack…' : fullPack ? 'Scan Full Pack' : step === 'mrp_box' ? 'Scan MRP Box' : 'Scan Name'}</button><div className="flex flex-wrap gap-2"><button type="button" onClick={() => captureInputRef.current?.click()} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-200"><Camera size={15} /> Capture Photo (Phone Camera)</button><button type="button" onClick={() => galleryInputRef.current?.click()} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-200"><ImagePlus size={15} /> Choose from Gallery</button><button type="button" onClick={() => onSkip?.(normalizePackScan(values))} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-200"><RotateCcw size={15} /> Skip / Enter Manually</button></div><input ref={captureInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void handleFile(file); }} /><input ref={galleryInputRef} type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void handleFile(file); }} /></footer>
    </section>
  </div>;
}
