import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import type { NewYearFireworks3DHandle } from '@/components/NewYearFireworks3D';
import { CELEBRATION_PHASE_TIMINGS, createInteractionThrottler } from '@/utils/fireworksEngine';

// Keep Three.js out of the initial application bundle. The greeting renders immediately.
const NewYearFireworks3D = lazy(() => import('@/components/NewYearFireworks3D'));

export type CelebrationSequencePhase = 'fireworks' | 'new-year-greeting' | 'main-website';

const GALA_EASE = [0.16, 1, 0.3, 1] as const;

export default function NewYearCelebrationOverlay() {
  const { isNewYearActive, isCelebrationVisible, dismissCelebration } = useNewYearTheme();
  const fireworksRef = useRef<NewYearFireworks3DHandle>(null);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [enhancementReady, setEnhancementReady] = useState(false);
  const [phase, setPhase] = useState<CelebrationSequencePhase>('fireworks');
  const [burstCount, setBurstCount] = useState(0);
  const [launchCount, setLaunchCount] = useState(0);
  const moveBurstToggleRef = useRef(false);

  const moveThrottler = useMemo(
    () =>
      createInteractionThrottler({
        minIntervalMs: 220,
        minDistancePx: 55,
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

  // Paint the card first; optional 3D starts after the browser has had time to show it.
  useEffect(() => {
    setEnhancementReady(false);
    if (!isNewYearActive || !isCelebrationVisible || reducedMotion) return;
    const timer = window.setTimeout(() => setEnhancementReady(true), 650);
    return () => window.clearTimeout(timer);
  }, [isNewYearActive, isCelebrationVisible, reducedMotion]);

  const completeTransition = useCallback(() => {
    dismissCelebration();
  }, [dismissCelebration]);

  // Strict state-driven 3-phase sequence timers (reset cleanly every time celebration opens/replays)
  useEffect(() => {
    if (!isNewYearActive || !isCelebrationVisible) return;

    setPhase('fireworks');
    moveThrottler.reset();

    const useReducedSeq = reducedMotion; // GPU fallback must never restart or extend the intro clock.
    const fireworksMs = useReducedSeq
      ? CELEBRATION_PHASE_TIMINGS.reducedFireworksMs
      : CELEBRATION_PHASE_TIMINGS.fireworksToGreetingMs;
    const greetingMs = useReducedSeq
      ? CELEBRATION_PHASE_TIMINGS.reducedGreetingMs
      : CELEBRATION_PHASE_TIMINGS.greetingDurationMs;
    const exitMs = useReducedSeq
      ? CELEBRATION_PHASE_TIMINGS.reducedExitMs
      : CELEBRATION_PHASE_TIMINGS.exitBurstMs;

    const greetingTimer = window.setTimeout(() => {
      setPhase('new-year-greeting');
    }, fireworksMs);

    const exitTimer = window.setTimeout(() => {
      setPhase('main-website');
      if (!useReducedSeq) {
        fireworksRef.current?.triggerFinaleSalvo();
      }
    }, fireworksMs + greetingMs);

    const doneTimer = window.setTimeout(() => {
      completeTransition();
    }, fireworksMs + greetingMs + exitMs);

    return () => {
      window.clearTimeout(greetingTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [isNewYearActive, isCelebrationVisible, reducedMotion, moveThrottler, completeTransition]);

  const fireAtPoint = useCallback(
    (clientX: number, clientY: number, isExplicitPress: boolean) => {
      if (reducedMotion || webglUnavailable) {
        setBurstCount((c) => c + 1);
        setLaunchCount((c) => c + 1);
        return;
      }
      if (isExplicitPress) {
        moveThrottler.recordExplicitBurst(clientX, clientY, performance.now());
        fireworksRef.current?.burstAtScreenPoint(clientX, clientY, 1.5);
        fireworksRef.current?.launchAtScreenPoint(
          clientX + (Math.random() - 0.5) * 90,
          Math.max(80, clientY - 40),
          { scale: 1.28 }
        );
      } else {
        moveBurstToggleRef.current = !moveBurstToggleRef.current;
        if (moveBurstToggleRef.current) {
          fireworksRef.current?.burstAtScreenPoint(clientX, clientY, 1.24);
        } else {
          fireworksRef.current?.launchAtScreenPoint(clientX, clientY, {
            instant: false,
            scale: 1.2,
          });
        }
      }
    },
    [reducedMotion, webglUnavailable, moveThrottler]
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      fireAtPoint(e.clientX, e.clientY, true);
    },
    [fireAtPoint]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const now = performance.now();
      if (!moveThrottler.shouldTriggerMove(e.clientX, e.clientY, now)) return;
      fireAtPoint(e.clientX, e.clientY, false);
    },
    [fireAtPoint, moveThrottler]
  );

  if (!isNewYearActive || !isCelebrationVisible) {
    return null;
  }

  const useStaticFallback = reducedMotion || webglUnavailable;
  const isExiting = phase === 'main-website';

  return (
    <motion.div
      key="newyear-celebration-overlay"
      data-testid="newyear-celebration-overlay"
      data-phase={phase}
      data-burst-count={burstCount}
      data-launch-count={launchCount}
      data-webgl={useStaticFallback ? 'false' : 'true'}
      role="dialog"
      aria-modal="true"
      aria-label={phase === 'fireworks' ? 'New Year 2027 Fireworks Show' : 'Happy New Year 2027'}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      initial={{ opacity: 1 }}
      animate={{ opacity: isExiting ? 0 : 1 }}
      transition={{ duration: isExiting ? (reducedMotion ? 0.15 : 0.46) : 0.2, ease: GALA_EASE }}
      style={{ touchAction: 'none' }}
      className="newyear-midnight-stage fixed inset-0 z-[80] overflow-hidden bg-[#070906] text-[#F8F0DB] select-none"
    >
      {/* Lightweight atmospheric backdrop is always visible, even before the GPU module is loaded. */}
      <div aria-hidden="true" className="newyear-midnight-atmosphere" />
      {!useStaticFallback && enhancementReady && (
        <div className="pointer-events-none absolute inset-0 z-0">
          <Suspense fallback={null}>
            <NewYearFireworks3D
              ref={fireworksRef}
              mode="celebration"
              themeMode="dark"
              softenCadence={phase === 'new-year-greeting'}
              onBurst={setBurstCount}
              onLaunch={setLaunchCount}
              onWebGLError={() => setWebglUnavailable(true)}
            />
          </Suspense>
        </div>
      )}
      <div aria-hidden="true" className="newyear-midnight-vignette" />
      <AnimatePresence>
        {phase === 'new-year-greeting' && (
          <motion.div
            key="phase-2-new-year-greeting"
            data-testid="newyear-greeting-phase"
            initial={{ opacity: 0, y: reducedMotion ? 0 : 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.12 : 0.42, ease: GALA_EASE }}
            className="newyear-greeting-layout"
          >
            <div className="newyear-greeting-card">
              <div aria-hidden="true" className="newyear-card-light" />
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.06 }}
                className="newyear-wordmark"
              >foundarly</motion.div>
              <p className="newyear-greeting-label">HAPPY NEW YEAR</p>
              <h1 aria-label="2027" className="newyear-display-year">
                {'2027'.split('').map((digit, i) => (
                  <span key={i} className="newyear-digit-mask" aria-hidden="true">
                    <motion.span
                      initial={{ y: reducedMotion ? 0 : '105%', opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ duration: reducedMotion ? 0.1 : 0.7, delay: reducedMotion ? 0 : i * 0.065, ease: GALA_EASE }}
                      className="newyear-digit"
                    >{digit}</motion.span>
                  </span>
                ))}
              </h1>
              <div aria-hidden="true" className="newyear-greeting-rule" />
              <motion.p
                initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, delay: reducedMotion ? 0 : 0.45, ease: GALA_EASE }}
                className="newyear-greeting-message"
              >Here’s to a year of bold beginnings.</motion.p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
