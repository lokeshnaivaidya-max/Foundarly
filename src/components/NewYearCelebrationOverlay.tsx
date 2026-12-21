import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworksFallback from '@/components/NewYearFireworksFallback';
import { GarlandCorner } from '@/components/ChristmasGarland';
import type { NewYearFireworks3DHandle } from '@/components/NewYearFireworks3D';
import { CELEBRATION_PHASE_TIMINGS, createInteractionThrottler } from '@/utils/fireworksEngine';

// Keep Three.js out of the initial application bundle. The greeting renders immediately.
const NewYearFireworks3D = lazy(() => import('@/components/NewYearFireworks3D'));

export type CelebrationSequencePhase = 'fireworks' | 'new-year-greeting' | 'main-website';

const GALA_EASE = [0.16, 1, 0.3, 1] as const;

export default function NewYearCelebrationOverlay() {
  const { isNewYearActive, isCelebrationVisible, dismissCelebration } = useNewYearTheme();
  const fireworksRef = useRef<NewYearFireworks3DHandle>(null);
  const fallbackRef = useRef<NewYearFireworks3DHandle>(null);
  const [gpuReady, setGpuReady] = useState(false);
  const gpuReadyRef = useRef(false);
  gpuReadyRef.current = gpuReady;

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
        minIntervalMs: 160,
        minDistancePx: 42,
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

  // Paint the scene first; optional 3D starts after the browser has had time to show it.
  useEffect(() => {
    setEnhancementReady(false);
    setGpuReady(false);
    if (!isNewYearActive || !isCelebrationVisible || reducedMotion) return;
    const timer = window.setTimeout(() => setEnhancementReady(true), 120);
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
        (fireworksRef.current && gpuReadyRef.current ? fireworksRef.current : fallbackRef.current)?.triggerFinaleSalvo();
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
      if (reducedMotion) return;
      const engine = gpuReady ? fireworksRef.current : fallbackRef.current;
      if (!engine) return;
      if (!gpuReady) { setBurstCount(c => c+1); setLaunchCount(c => c+1); }
      if (isExplicitPress) {
        moveThrottler.recordExplicitBurst(clientX, clientY, performance.now());
        engine.burstAtScreenPoint(clientX, clientY, 1.5);
        engine.launchAtScreenPoint(
          clientX + (Math.random() - 0.5) * 90,
          Math.max(80, clientY - 40),
          { scale: 1.28 }
        );
      } else {
        moveBurstToggleRef.current = !moveBurstToggleRef.current;
        if (moveBurstToggleRef.current) {
          engine.burstAtScreenPoint(clientX, clientY, 1.24);
        } else {
          engine.launchAtScreenPoint(clientX, clientY, {
            instant: false,
            scale: 1.2,
          });
        }
      }
    },
    [reducedMotion, gpuReady, moveThrottler]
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

  const useStaticFallback = reducedMotion;
  const showWebGL = !reducedMotion && !webglUnavailable && enhancementReady;
  const isExiting = phase === 'main-website';

  return (
    <motion.div
      key="newyear-celebration-overlay"
      data-testid="newyear-celebration-overlay"
      data-phase={phase}
      data-burst-count={burstCount}
      data-launch-count={launchCount}
      data-webgl={gpuReady ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-label={phase === 'fireworks' ? 'New Year 2027 Fireworks Show' : 'HAPPY NEW YEAR 2027'}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      initial={{ opacity: 1, clipPath: 'inset(0% 0% 0% 0%)' }}
      animate={{ opacity: isExiting && reducedMotion ? 0 : 1, clipPath: isExiting && !reducedMotion ? 'inset(0% 0% 100% 0%)' : 'inset(0% 0% 0% 0%)' }}
      transition={{ duration: isExiting ? (reducedMotion ? 0.15 : 0.50) : 0.2, ease: [0.56, 0, 0.22, 1] }}
      style={{ touchAction: 'none' }}
      className="newyear-midnight-stage fixed inset-0 z-[80] overflow-hidden bg-[#091728] text-white select-none"
    >
      {/* Lightweight atmospheric backdrop is always visible, even before the GPU module is loaded. */}
      <div aria-hidden="true" className="newyear-midnight-atmosphere" />
      {!useStaticFallback && !gpuReady && <NewYearFireworksFallback ref={fallbackRef} mode="celebration" />}
      {showWebGL && (
        <div className="pointer-events-none absolute inset-0 z-0">
          <Suspense fallback={null}>
            <NewYearFireworks3D
              ref={fireworksRef}
              mode="celebration"
              themeMode="dark"
              softenCadence={false}
              cinematicPhase={phase}
              onBurst={setBurstCount}
              onLaunch={setLaunchCount}
              onReady={() => setGpuReady(true)}
              onWebGLError={() => { setGpuReady(false); setWebglUnavailable(true); }}
            />
          </Suspense>
        </div>
      )}
      <div aria-hidden="true" className="newyear-midnight-vignette" />
      {!reducedMotion && <motion.div aria-hidden="true" className="newyear-daybreak-light" initial={{opacity:0}} animate={{opacity:isExiting ? .9 : 0}} transition={{duration:.48,ease:'easeIn'}} />}
      <GarlandCorner position="top-left" size="hero" className="midnight-intro-garland" />
      <GarlandCorner position="top-right" size="hero" className="midnight-intro-garland" />
      <AnimatePresence>
        {phase === 'new-year-greeting' && (
          <motion.div
            key="phase-2-new-year-greeting"
            data-testid="newyear-greeting-phase"
            initial={{ opacity: 0, y: reducedMotion ? 0 : 24, scale: reducedMotion ? 1 : .96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: reducedMotion ? 1 : 1.035 }}
            transition={{ duration: reducedMotion ? 0.12 : 0.42, ease: GALA_EASE }}
            className="newyear-greeting-layout"
          >
            <div className="newyear-wish-scene">
              <motion.div className="newyear-wordmark" initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}} transition={{duration:.4,ease:GALA_EASE}}>
                <span className="midnight-brand"><span className="midnight-brand-mark" aria-hidden="true"><img src="/foundarly-logo.png?v=20261104" alt="" /></span>Foundarly</span>
              </motion.div>
              <motion.p
                className="newyear-greeting-label"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: GALA_EASE }}
              >Happy New Year</motion.p>
              <h1 aria-label="2027" className="newyear-display-year">
                {'2027'.split('').map((digit, i) => (
                  <motion.span key={i} aria-hidden="true" data-digit={digit}
                    className="newyear-digit"
                    initial={{ opacity: 0, y: reducedMotion ? 0 : 34, rotateX: reducedMotion ? 0 : -80, scale: .86 }}
                    animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
                    transition={{ duration: reducedMotion ? .1 : .68, delay: reducedMotion ? 0 : i*.055, ease: GALA_EASE }}
                  >{digit}</motion.span>
                ))}
              </h1>
              <motion.p
                className="newyear-greeting-message"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: .4, delay: .35, ease: GALA_EASE }}
              >Wishing you a year of growth, bold ideas and extraordinary success.</motion.p>
              <motion.div aria-hidden="true" className="midnight-intro-rule" initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={{ duration: .65, delay: .55, ease: GALA_EASE }} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

