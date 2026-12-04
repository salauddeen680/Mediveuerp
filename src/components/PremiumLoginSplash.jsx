import React, { useEffect, useRef, useState } from 'react';
import { Check, SkipForward } from 'lucide-react';
import { loginSplashDuration } from '../lib/loginSplash.js';

const STAGES = ['VERIFYING STORE VAULT', 'SYNCING GST & STOCK', 'COUNTER READY'];

function ParticleVortex({ reducedMotion }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !context || reducedMotion) return undefined;
    let raf = 0;
    const particles = [];
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(window.innerWidth < 640 ? 48 : 70, Math.max(24, Math.round(bounds.width / 8)));
      particles.length = 0;
      for (let i = 0; i < count; i += 1) particles.push({ angle: Math.random() * Math.PI * 2, radius: .18 + Math.random() * .48, speed: .00045 + Math.random() * .0008, size: 1 + Math.random() * 1.6, alpha: .3 + Math.random() * .6 });
    };
    const draw = (time) => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const cx = width / 2;
      const cy = height / 2;
      context.clearRect(0, 0, width, height);
      particles.forEach((particle) => {
        particle.angle += particle.speed * 16;
        particle.radius = Math.max(.025, particle.radius - .00032);
        const radius = particle.radius * Math.min(width, height) * .68;
        const x = cx + Math.cos(particle.angle + time * .00012) * radius;
        const y = cy + Math.sin(particle.angle + time * .00012) * radius * .62;
        context.globalAlpha = particle.alpha;
        context.fillStyle = '#77e4df';
        context.beginPath();
        context.arc(x, y, particle.size, 0, Math.PI * 2);
        context.fill();
        if (particle.radius <= .026) particle.radius = .28 + Math.random() * .42;
      });
      context.globalAlpha = 1;
      raf = window.requestAnimationFrame(draw);
    };
    resize();
    raf = window.requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [reducedMotion]);

  return <canvas ref={canvasRef} className="login-splash-particles" aria-hidden="true" />;
}

export default function PremiumLoginSplash({ onComplete, onSkip }) {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [progress, setProgress] = useState(0);
  const progressBarRef = useRef(null);
  const [stage, setStage] = useState(0);
  const [granted, setGranted] = useState(false);
  const [animationFinished, setAnimationFinished] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    media.addEventListener?.('change', updateMotion);
    const start = performance.now();
    let raf = 0;
    let lastProgressUpdate = -100;
    let previousStage = -1;
    let hasGrantedAccess = false;
    const tick = (time) => {
      const elapsed = time - start;
      const duration = loginSplashDuration(reducedMotion);
      const ratio = Math.min(1, elapsed / duration);
      const percent = Math.round((1 - (1 - ratio) ** 3) * 100);
      if (progressBarRef.current) progressBarRef.current.style.transform = `scaleX(${percent / 100})`;
      if (elapsed - lastProgressUpdate >= 120 || percent === 100) {
        setProgress(percent);
        lastProgressUpdate = elapsed;
      }
      const nextStage = reducedMotion ? 0 : elapsed < 800 ? 0 : elapsed < 1400 ? 1 : 2;
      if (nextStage !== previousStage) { setStage(nextStage); previousStage = nextStage; }
      if (!reducedMotion && elapsed >= 2000 && !hasGrantedAccess) { setGranted(true); hasGrantedAccess = true; }
      if (elapsed >= duration) {
        setAnimationFinished(true);
        onComplete?.();
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      media.removeEventListener?.('change', updateMotion);
    };
  }, [onComplete, reducedMotion]);

  return <div className={`login-splash ${granted ? 'is-granted' : ''} ${reducedMotion ? 'is-reduced' : ''}`} role="status" aria-live="polite" aria-label={granted ? 'Access granted' : STAGES[stage]}>
    {!animationFinished && <ParticleVortex reducedMotion={reducedMotion} />}
    <div className="login-splash-vault" aria-hidden="true">
      <div className="login-vault-door login-vault-door-left" />
      <div className="login-vault-door login-vault-door-right" />
      <div className="login-vault-core">
        <div className="login-hud-ring login-hud-ring-outer" />
        <div className="login-hud-ring login-hud-ring-inner" />
        <svg className="login-splash-mark" viewBox="0 0 100 100" role="img" aria-label="Mediveu">
          <defs><linearGradient id="mediveu-mark-gradient" x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#55b9f6" /><stop offset="1" stopColor="#61d8cf" /></linearGradient></defs>
          <path className="login-mark-path" d="M19 71V30l15 24 16-28 16 28 15-24v41" fill="none" stroke="url(#mediveu-mark-gradient)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7" />
        </svg>
        <span className="login-vault-tile">MEDIVEU VAULT</span>
        <span className="login-vault-layer login-vault-layer-stock">LIVE STOCK</span>
        <span className="login-vault-layer login-vault-layer-ledger">GST LEDGER</span>
        <span className="login-energy-orbs" aria-hidden="true"><i /><i /><i /><i /></span>
        <span className="login-shockwave login-shockwave-one" />
        <span className="login-shockwave login-shockwave-two" />
        <span className="login-vault-scan" />
      </div>
    </div>
    <div className="login-splash-copy">
      <p className="login-splash-status">{granted ? <><Check size={15} /> ACCESS GRANTED</> : STAGES[stage]}</p>
      <div className="login-splash-progress" role="progressbar" aria-label="Preparing store workspace" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span ref={progressBarRef} /></div>
      <span className="login-splash-percent">{progress}%</span>
    </div>
    <button type="button" className="login-splash-skip" onClick={onSkip}><SkipForward size={14} /> Skip</button>
  </div>;
}
