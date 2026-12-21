import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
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
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const moveThrottler = useMemo(
    () =>
      createInteractionThrottler({
        minIntervalMs: 700,
        minDistancePx: 110,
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

  const eligible = isNewYearActive && !isCelebrationVisible && !isExcludedRoute && !reducedMotion && !webglUnavailable;

  // Let the underlying page paint and become interactive before setting up the ambient canvas.
  // Coarse-pointer devices keep the festive theme without continuous GPU work.
  useEffect(() => {
    setReady(false);
    if (!eligible || !window.matchMedia('(pointer: fine)').matches) return;
    const timer = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, [eligible]);

  const shouldRender = eligible && ready;

  useEffect(() => {
    if (!shouldRender) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!moveThrottler.shouldTriggerMove(e.clientX, e.clientY, performance.now())) {
        return;
      }
      fireworksRef.current?.burstAtScreenPoint(e.clientX, e.clientY, 0.86);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;
      moveThrottler.recordExplicitBurst(e.clientX, e.clientY, performance.now());
      fireworksRef.current?.burstAtScreenPoint(e.clientX, e.clientY, 1.05);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [shouldRender, moveThrottler]);

  if (!shouldRender) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-testid="newyear-ambient-sky"
      data-theme-mode={theme}
      className={`pointer-events-none fixed inset-0 z-[5] overflow-hidden transition-opacity duration-300 ${
        theme === 'light' ? 'opacity-35' : 'opacity-50'
      }`}
    >
      <Suspense fallback={null}>
        <NewYearFireworks3D
          ref={fireworksRef}
          mode="ambient"
          themeMode={theme}
          onWebGLError={() => setWebglUnavailable(true)}
        />
      </Suspense>
    </div>
  );
}
