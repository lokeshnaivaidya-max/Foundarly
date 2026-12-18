import { useEffect, useRef, useState } from 'react';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
}

interface DustMote {
  x: number;
  y: number;
  vy: number;
  vx: number;
  radius: number;
  alpha: number;
  phase: number;
}

const CELEBRATION_PALETTE = [
  'rgba(255, 244, 210, ',
  'rgba(235, 204, 128, ',
  'rgba(218, 176, 72, ',
  'rgba(226, 232, 240, ',
  'rgba(186, 230, 253, ',
];

const STATIC_STARS = [
  { top: '14%', left: '10%', size: 4, opacity: 0.45 },
  { top: '24%', left: '84%', size: 5, opacity: 0.5 },
  { top: '38%', left: '18%', size: 3, opacity: 0.35 },
  { top: '52%', left: '90%', size: 4, opacity: 0.4 },
  { top: '68%', left: '12%', size: 3, opacity: 0.3 },
  { top: '20%', left: '56%', size: 3, opacity: 0.35 },
  { top: '76%', left: '78%', size: 4, opacity: 0.4 },
];

/**
 * Lightweight, GPU-friendly New Year 2027 champagne-gold & silver ambient fireworks & embers.
 * - Respects `prefers-reduced-motion` (renders calm static starlight instead).
 * - Pauses automatically when tab is hidden or section scrolls out of view.
 * - Zero layout shift (`pointer-events-none`, `aria-hidden="true"`).
 */
export function NewYearEffects({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isVisible = true;
    let lastBurstAt = 0;

    const sparks: Spark[] = [];
    const motes: DustMote[] = [];

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(rect.width, 1);
      height = Math.max(rect.height, 1);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Keep mote density lightweight (especially on mobile)
      const targetMotes = width < 640 ? 12 : 24;
      while (motes.length < targetMotes) {
        motes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.16,
          vy: -0.14 - Math.random() * 0.24,
          radius: 1 + Math.random() * 1.7,
          alpha: 0.2 + Math.random() * 0.38,
          phase: Math.random() * Math.PI * 2,
        });
      }
      if (motes.length > targetMotes) {
        motes.length = targetMotes;
      }
    };

    const spawnBurst = () => {
      if (width < 100 || height < 100) return;
      // Place bursts along upper/side framing areas so center hero text stays crisp
      const leftSide = Math.random() < 0.5;
      const cx = leftSide
        ? width * (0.1 + Math.random() * 0.24)
        : width * (0.66 + Math.random() * 0.24);
      const cy = height * (0.14 + Math.random() * 0.36);

      const count = width < 640 ? 18 : 28;
      const colorPrefix =
        CELEBRATION_PALETTE[Math.floor(Math.random() * CELEBRATION_PALETTE.length)];

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.22;
        const speed = 0.8 + Math.random() * 1.55;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 0.9,
          decay: 0.011 + Math.random() * 0.009,
          size: 1.2 + Math.random() * 1.5,
          color: colorPrefix,
        });
      }
    };

    resize();
    // Initial gentle welcome burst shortly after mount
    const initialTimer = window.setTimeout(() => {
      if (isVisible && document.visibilityState === 'visible') {
        spawnBurst();
        lastBurstAt = performance.now();
      }
    }, 350);

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(container);

    const onResize = () => resize();
    window.addEventListener('resize', onResize, { passive: true });

    let lastRenderAt = 0;

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);

      if (!isVisible || document.visibilityState !== 'visible') {
        return;
      }

      if (now - lastRenderAt < 32) {
        return;
      }
      lastRenderAt = now;

      ctx.clearRect(0, 0, width, height);

      // Gentle burst cadence every ~2.8 - 3.6 seconds
      if (now - lastBurstAt > 3100 && sparks.length < 70) {
        spawnBurst();
        lastBurstAt = now;
      }

      // Draw & update subtle floating gold motes
      for (const mote of motes) {
        mote.x += mote.vx;
        mote.y += mote.vy;
        mote.phase += 0.025;

        if (mote.y < -8) {
          mote.y = height + 8;
          mote.x = Math.random() * width;
        }
        if (mote.x < -8) mote.x = width + 8;
        if (mote.x > width + 8) mote.x = -8;

        const twinkle = mote.alpha * (0.65 + 0.35 * Math.sin(mote.phase));
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(240, 210, 138, ${twinkle.toFixed(3)})`;
        ctx.fill();
      }

      // Draw & update subtle champagne-gold firework sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.985;
        s.vy = s.vy * 0.985 + 0.018; // subtle gravity arc
        s.alpha -= s.decay;

        if (s.alpha <= 0.02) {
          sparks.splice(i, 1);
          continue;
        }

        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fillStyle = `${s.color}${s.alpha.toFixed(3)})`;
        ctx.fill();
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.clearTimeout(initialTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      observer.disconnect();
    };
  }, [reducedMotion]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden pointer-events-none select-none ${className}`}
    >
      {reducedMotion ? (
        STATIC_STARS.map((star, idx) => (
          <span
            key={idx}
            className="absolute rounded-full bg-amber-200"
            style={{
              top: star.top,
              left: star.left,
              width: `${star.size}px`,
              height: `${star.size}px`,
              opacity: star.opacity,
            }}
          />
        ))
      ) : (
        <canvas ref={canvasRef} className="w-full h-full block" />
      )}
    </div>
  );
}

export default NewYearEffects;
