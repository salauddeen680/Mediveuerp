import React, { useEffect, useRef, useState } from 'react';
import * as ReactDOM from 'react-dom';
import './MediveuFusionLoader.css';

const STAGES = [
  'INITIALIZING STORE VAULT',
  'SYNCING GST & LIVE STOCK',
  'PREPARING COUNTER',
];
const FRAME_MS = 1000 / 60;
const DEFAULT_DURATION = 2630;

export default function MediveuFusionLoader({
  onComplete,
  onSkip,
  duration = DEFAULT_DURATION,
  showSkip = Boolean(onSkip),
  label = 'Loading your store',
}) {
  const [portalRoot, setPortalRoot] = useState(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [stage, setStage] = useState(0);
  const [progress, setProgress] = useState(0);
  const [granted, setGranted] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [shockwave, setShockwave] = useState(false);
  const canvasRef = useRef(null);
  const progressRef = useRef(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    setPortalRoot(document.body);
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotionPreference = () => setReducedMotion(media.matches);
    updateMotionPreference();
    media.addEventListener?.('change', updateMotionPreference);
    return () => media.removeEventListener?.('change', updateMotionPreference);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = !reducedMotion ? canvas?.getContext('2d', { alpha: true }) : null;
    if (!canvas || !context) return undefined;

    let frame = 0;
    let lastTime = 0;
    let elapsed = 0;
    const particles = [];
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles.length = 0;
      const count = window.innerWidth <= 640 ? 48 : 70;
      for (let index = 0; index < count; index += 1) {
        particles.push({
          angle: Math.random() * Math.PI * 2,
          radius: 0.2 + Math.random() * 0.55,
          speed: 0.004 + Math.random() * 0.008,
          size: 0.7 + Math.random() * 1.3,
          alpha: 0.2 + Math.random() * 0.65,
        });
      }
    };

    const draw = (now) => {
      const delta = lastTime ? Math.min((now - lastTime) / FRAME_MS, 2.5) : 1;
      lastTime = now;
      elapsed += delta;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      context.clearRect(0, 0, width, height);
      context.fillStyle = '#67e8f9';
      for (const particle of particles) {
        particle.angle += particle.speed * delta;
        particle.radius = Math.max(0.035, particle.radius - 0.00035 * delta);
        const radius = particle.radius * Math.min(width, height) * 0.72;
        const x = width / 2 + Math.cos(particle.angle) * radius;
        const y = height / 2 + Math.sin(particle.angle) * radius * 0.62;
        context.globalAlpha = particle.alpha;
        context.beginPath();
        context.arc(x, y, particle.size, 0, Math.PI * 2);
        context.fill();
        if (particle.radius <= 0.04) {
          particle.radius = 0.28 + Math.random() * 0.45;
          particle.angle = Math.random() * Math.PI * 2;
        }
      }
      context.globalAlpha = 1;
      frame = window.requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener('resize', resize);
    frame = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [portalRoot, reducedMotion]);

  useEffect(() => {
    if (!portalRoot) return undefined;
    let frame = 0;
    let lastTime = 0;
    let elapsed = 0;
    let lastProgress = -1;
    let didGrant = false;
    let didOpen = false;
    const animationDuration = reducedMotion ? 450 : duration;

    const tick = (now) => {
      const delta = lastTime ? Math.min(Math.max((now - lastTime) / FRAME_MS, 0), 2.5) : 1;
      lastTime = now;
      elapsed += delta * FRAME_MS;
      const loopingProgress = Math.min(94, Math.round((elapsed / animationDuration) * 94));
      const progressValue = onCompleteRef.current
        ? Math.min(100, Math.round((elapsed / animationDuration) * 100))
        : loopingProgress;
      if (progressRef.current) progressRef.current.style.width = `${progressValue}%`;
      if (progressValue !== lastProgress) {
        setProgress(progressValue);
        lastProgress = progressValue;
      }

      const nextStage = onCompleteRef.current
        ? Math.min(2, Math.floor((elapsed / animationDuration) * 3))
        : Math.floor(elapsed / 1050) % STAGES.length;
      setStage((current) => (current === nextStage ? current : nextStage));

      if (onCompleteRef.current && elapsed >= animationDuration * 0.7 && !didGrant) {
        didGrant = true;
        setGranted(true);
        setShockwave(true);
      }
      if (onCompleteRef.current && elapsed >= animationDuration * 0.76 && !didOpen) {
        didOpen = true;
        setDoorsOpen(true);
      }
      if (onCompleteRef.current && elapsed >= animationDuration) {
        window.cancelAnimationFrame(frame);
        onCompleteRef.current?.();
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [duration, portalRoot, reducedMotion]);

  const skip = () => {
    setGranted(true);
    setDoorsOpen(true);
    setShockwave(true);
    onSkip?.();
  };

  if (!portalRoot) return null;

  const overlayClass = ['ml-overlay', granted && 'ml-unlocked'].filter(Boolean).join(' ');
  return ReactDOM.createPortal(
    <div className={overlayClass} role="status" aria-live="polite" aria-label={granted ? 'Access granted' : `${label}: ${STAGES[stage]}`}>
      <canvas ref={canvasRef} className={`ml-vortex${doorsOpen ? ' ml-fade' : ''}`} aria-hidden="true" />
      <div className={`ml-core${doorsOpen ? ' ml-exit' : ''}`}>
        <div className="ml-hud" aria-hidden="true">
          <div className="ml-aura" />
          <div className="ml-ring-outer" />
          <div className="ml-ring-inner" />
          <i className="ml-orb ml-o1" />
          <i className="ml-orb ml-o2" />
          <i className="ml-orb ml-o3" />
          <i className="ml-orb ml-o4" />
          <div className="ml-holo">
            <div className="ml-plate ml-p-back" />
            <div className="ml-plate ml-p-mid" />
            <div className="ml-plate ml-p-top">
              <img className="ml-logo-img" src="/logo.webp" alt="Mediveu ERP Logo" />
              <span className="ml-sheen" />
              <span className="ml-laser" />
            </div>
          </div>
          <div className={`ml-shockwave${shockwave ? ' ml-fire' : ''}`} />
          <div className={`ml-shockwave ml-s2${shockwave ? ' ml-fire' : ''}`} />
        </div>
        <div className="ml-brand">MEDIVEU ERP</div>
        <div className="ml-status"><span className="ml-dot" aria-hidden="true" />{granted ? 'ACCESS GRANTED' : STAGES[stage]}</div>
        <div className="ml-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div ref={progressRef} className="ml-bar-fill" />
        </div>
        <span className="ml-pct" aria-hidden="true">{progress}%</span>
      </div>
      <div className={`ml-doors${doorsOpen ? ' ml-open' : ''}`} aria-hidden="true">
        <div className="ml-door ml-door-left" />
        <div className="ml-door ml-door-right" />
      </div>
      {showSkip && !granted && <button type="button" className="ml-skip" onClick={skip}>Skip</button>}
    </div>,
    document.body,
  );
}
