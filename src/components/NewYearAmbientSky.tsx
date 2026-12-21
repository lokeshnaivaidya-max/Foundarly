import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworksFallback from '@/components/NewYearFireworksFallback';
import type { NewYearFireworks3DHandle } from '@/components/NewYearFireworks3D';
const NewYearFireworks3D = lazy(() => import('@/components/NewYearFireworks3D'));
import { useTheme } from '@/contexts/ThemeContext';
import { createInteractionThrottler } from '@/utils/fireworksEngine';

const EXCLUDED_PATH_PREFIXES = [
  '/admin',
  '/consultant/dashboard',
  '/consultant-dashboard',
  '/meeting',
  '/camera-test',
  '/booking',
  '/upi-payment',
  '/login',
  '/reset-password',
];

/**
 * Persistent site-wide interactive 3D fireworks backdrop rendered when the New Year 2027
 * theme is active on public pages (after the opening celebration sequence finishes).
 *
 * Uses a pointer-events-none canvas and listens on `window` so every button, link, form,
 * WhatsApp button, and AI chatbot remains 100% interactive.
 */
export default function NewYearAmbientSky() {
  const { isNewYearActive, isCelebrationVisible } = useNewYearTheme();
  const { theme } = useTheme();
  const location = useLocation();
  const fireworksRef = useRef<NewYearFireworks3DHandle>(null);
  const fallbackRef = useRef<NewYearFireworks3DHandle>(null);
  const [gpuReady, setGpuReady] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const moveThrottler = useMemo(
    () =>
      createInteractionThrottler({
        minIntervalMs: 360,
        minDistancePx: 75,
      }),
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isExcludedRoute = EXCLUDED_PATH_PREFIXES.some(
    (prefix) => location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)
  );

  const eligible = isNewYearActive && !isCelebrationVisible && !isExcludedRoute && !reducedMotion;

  // Let the underlying page paint and become interactive before setting up the ambient canvas.
  // Touch devices also get interactive fireworks, with bounded particle counts.
  useEffect(() => {
    setReady(false);
    setGpuReady(false);
    if (!eligible) return;
    const timer = window.setTimeout(() => setReady(true), 320);
    return () => window.clearTimeout(timer);
  }, [eligible]);

  const shouldRender = eligible && ready;

  useEffect(() => {
    if (!shouldRender) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return; // Taps celebrate, scrolling never interferes.
      if (!moveThrottler.shouldTriggerMove(e.clientX, e.clientY, performance.now())) {
        return;
      }
      (gpuReady ? fireworksRef.current : fallbackRef.current)?.burstAtScreenPoint(e.clientX, e.clientY, 0.86);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;
      moveThrottler.recordExplicitBurst(e.clientX, e.clientY, performance.now());
      (gpuReady ? fireworksRef.current : fallbackRef.current)?.burstAtScreenPoint(e.clientX, e.clientY, 1.05);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [shouldRender, moveThrottler, gpuReady]);

  if (!shouldRender) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-testid="newyear-ambient-sky"
      data-theme-mode={theme}
      className={`pointer-events-none fixed inset-0 z-[35] overflow-hidden transition-opacity duration-300 ${
        theme === 'light' ? 'opacity-65' : 'opacity-80'
      }`}
    >
      {!gpuReady && <NewYearFireworksFallback ref={fallbackRef} mode="ambient" light={theme === 'light'} />}
      {!webglUnavailable && (
        <Suspense fallback={null}>
          <NewYearFireworks3D
            ref={fireworksRef}
            mode="ambient"
            themeMode={theme}
            onReady={() => setGpuReady(true)}
            onWebGLError={() => { setGpuReady(false); setWebglUnavailable(true); }}
          />
        </Suspense>
      )}
    </div>
  );
}
