import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import './PremiumLoginSplash.css';

const STAGES = [
  'INITIALIZING STORE VAULT',
  'SYNCING GST & LIVE STOCK',
  'PREPARING COUNTER',
];
const FRAME_MS = 16.667;
const ANIMATION_DURATION = 2630;
const ACCESS_GRANTED_AT = 1850;
const DOORS_OPEN_AT = 1990;

function createParticle(width, height) {
  return {
    angle: Math.random() * Math.PI * 2,
    radius: 0.22 + Math.random() * 0.5,
    speed: 0.006 + Math.random() * 0.009,
    size: 0.8 + Math.random() * 1.4,
    alpha: 0.25 + Math.random() * 0.65,
    width,
    height,
  };
}

export default function PremiumLoginSplash({ onComplete, onSkip }) {
  const canvasRef = useRef(null);
  const progressBarRef = useRef(null);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState(0);
  const [granted, setGranted] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotionPreference = () => setReducedMotion(media.matches);
    media.addEventListener?.('change', updateMotionPreference);
    return () => media.removeEventListener?.('change', updateMotionPreference);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = !reducedMotion ? canvas?.getContext('2d', { alpha: true }) : null;
    let raf = 0;
    let lastTs = 0;
    let elapsed = 0;
    let previousStage = -1;
    let lastProgress = -1;
    let grantedAccess = false;
    let doorsHaveOpened = false;
    let burst = 0;
    let particles = [];

    const resizeCanvas = () => {
      if (!canvas || !context) return;
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = window.innerWidth <= 640 ? 48 : 70;
      particles = Array.from({ length: count }, () => createParticle(bounds.width, bounds.height));
    };

    const renderParticles = (dt) => {
      if (!canvas || !context) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const centerX = width / 2;
      const centerY = height / 2;
      context.clearRect(0, 0, width, height);

      for (const particle of particles) {
        particle.angle += particle.speed * dt;
        particle.radius = Math.max(0.025, particle.radius - 0.00046 * dt);
        const radius = particle.radius * Math.min(width, height) * 0.72;
        const x = centerX + Math.cos(particle.angle) * radius;
        const y = centerY + Math.sin(particle.angle) * radius * 0.62;
        const burstDistance = burst > 0 ? (1 - burst) * Math.min(width, height) * 0.35 : 0;
        const burstX = burstDistance * Math.cos(particle.angle);
        const burstY = burstDistance * Math.sin(particle.angle);
        context.globalAlpha = particle.alpha * (burst > 0 ? 1 - burst * 0.62 : 1);
        context.fillStyle = '#73ddd3';
        context.beginPath();
        context.arc(x + burstX, y + burstY, particle.size, 0, Math.PI * 2);
        context.fill();
        if (particle.radius <= 0.026) {
          particle.radius = 0.3 + Math.random() * 0.42;
          particle.angle = Math.random() * Math.PI * 2;
        }
      }
      context.globalAlpha = 1;
      burst = Math.max(0, burst - 0.018 * dt);
    };

    if (canvas && context) {
      resizeCanvas();
      window.addEventListener('resize', resizeCanvas);
    }

    const tick = (now) => {
      const dt = lastTs ? Math.min(Math.max((now - lastTs) / FRAME_MS, 0), 2.5) : 1;
      lastTs = now;
      elapsed += dt * FRAME_MS;
      const duration = reducedMotion ? 450 : ANIMATION_DURATION;
      const ratio = Math.min(1, elapsed / duration);
      const percent = Math.round((1 - (1 - ratio) ** 3) * 100);

      if (progressBarRef.current) progressBarRef.current.style.transform = `scaleX(${percent / 100})`;
      if (percent !== lastProgress) {
        setProgress(percent);
        lastProgress = percent;
      }

      const nextStage = reducedMotion ? 2 : elapsed < 800 ? 0 : elapsed < 1450 ? 1 : 2;
      if (nextStage !== previousStage) {
        setStage(nextStage);
        previousStage = nextStage;
      }

      if (!reducedMotion && elapsed >= ACCESS_GRANTED_AT && !grantedAccess) {
        grantedAccess = true;
        burst = 1;
        setGranted(true);
      }
      if (!reducedMotion && elapsed >= DOORS_OPEN_AT && !doorsHaveOpened) {
        doorsHaveOpened = true;
        setDoorsOpen(true);
      }

      renderParticles(dt);
      if (elapsed >= duration) {
        if (percent !== 100) {
          setProgress(100);
          if (progressBarRef.current) progressBarRef.current.style.transform = 'scaleX(1)';
        }
        window.cancelAnimationFrame(raf);
        onComplete?.();
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      if (canvas && context) {
        window.removeEventListener('resize', resizeCanvas);
        context.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [onComplete, reducedMotion]);

  const overlayClass = [
    'ml-overlay',
    granted && 'ml-unlocked',
    doorsOpen && 'ml-doors-open',
    reducedMotion && 'ml-reduced-motion',
  ].filter(Boolean).join(' ');

  return (
    <div className={overlayClass} role="status" aria-live="polite" aria-label={granted ? 'Access granted' : STAGES[stage]}>
      <canvas ref={canvasRef} className="ml-particles" aria-hidden="true" />
      <div className="ml-aura" aria-hidden="true" />
      <div className="ml-vault-scene" aria-hidden="true">
        <div className="ml-ring-outer" />
        <div className="ml-ring-inner" />
        <div className="ml-stack">
          <div className="ml-p-layer ml-p-ledger">GST LEDGER</div>
          <div className="ml-p-layer ml-p-stock">LIVE STOCK</div>
          <div className="ml-p-layer ml-p-top">
            <img src="/logo.webp" className="ml-logo-img" alt="" />
            <span className="ml-sheen" />
            <span className="ml-laser" />
          </div>
        </div>
        <div className="ml-orbs" aria-hidden="true"><i className="ml-orb" /><i className="ml-orb" /><i className="ml-orb" /><i className="ml-orb" /></div>
        <div className="ml-shockwave ml-shockwave-one" />
        <div className="ml-shockwave ml-shockwave-two" />
        <div className="ml-doors" aria-hidden="true">
          <span className="ml-door ml-door-left" />
          <span className="ml-door ml-door-right" />
        </div>
      </div>
      <div className="ml-copy">
        <p className="ml-status">{granted ? <><Check size={15} aria-hidden="true" /> ACCESS GRANTED</> : STAGES[stage]}</p>
        <div className="ml-progress" role="progressbar" aria-label="Preparing store workspace" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span ref={progressBarRef} />
        </div>
        <span className="ml-percent">{progress}%</span>
      </div>
      <button type="button" className="ml-skip" onClick={onSkip}>Skip ›</button>
    </div>
  );
}
