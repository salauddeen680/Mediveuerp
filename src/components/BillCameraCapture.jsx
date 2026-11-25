import React, { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, FlashlightOff, X } from 'lucide-react';

export default function BillCameraCapture({ onCapture, onClose, onError }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let disposed = false;
    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1400 } }, audio: false });
        if (disposed) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        const track = stream.getVideoTracks()[0];
        setTorchAvailable(Boolean(track?.getCapabilities?.().torch));
      } catch {
        if (!disposed) setError('Camera access is unavailable. Allow camera permission and try again, or choose a photo/file instead.');
      }
    };
    start();
    return () => {
      disposed = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch { setError('This camera could not change its flashlight setting.'); }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const scale = Math.min(1, 1400 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d', { alpha: false })?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob) { setError('Could not capture this photo.'); return; }
    onCapture(new File([blob], `purchase-bill-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  };

  return <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-3" role="dialog" aria-modal="true" aria-labelledby="bill-camera-title">
    <section className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-white shadow-2xl">
      <header className="flex items-center justify-between border-b border-white/10 p-3"><h2 id="bill-camera-title" className="font-bold">Capture purchase bill</h2><div className="flex items-center gap-1">{torchAvailable && <button type="button" onClick={toggleTorch} aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'} aria-pressed={torchOn} className="rounded-lg p-2 hover:bg-white/10">{torchOn ? <FlashlightOff size={19} /> : <Flashlight size={19} />}</button>}<button type="button" aria-label="Close camera" onClick={onClose} className="rounded-lg p-2 hover:bg-white/10"><X size={19} /></button></div></header>
      <div className="p-3"><video ref={videoRef} className="max-h-[65dvh] min-h-56 w-full rounded-xl bg-black object-contain" autoPlay muted playsInline aria-label="Live rear camera preview" />
        {error && <p role="alert" className="mt-3 rounded-lg bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
        {!torchAvailable && !error && <p className="mt-2 text-center text-xs text-slate-400">Flashlight control is not available on this camera.</p>}
        <button type="button" disabled={Boolean(error)} onClick={capture} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-sky px-4 font-bold text-slate-950 disabled:opacity-50"><Camera size={18} /> Capture bill</button>
      </div>
    </section>
  </div>;
}
