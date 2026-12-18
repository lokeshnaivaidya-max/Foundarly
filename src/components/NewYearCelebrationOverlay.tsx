import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworks3D, {
  NewYearFireworks3DHandle,
} from '@/components/NewYearFireworks3D';
import { shouldTriggerPointerFirework } from '@/utils/fireworksEngine';

const FALLBACK_STARS = [
  { top: '12%', left: '14%', size: 3, color: '#FDE68A' },
  { top: '18%', left: '78%', size: 4, color: '#E2E8F0' },
  { top: '28%', left: '44%', size: 2.5, color: '#FDE68A' },
  { top: '34%', left: '88%', size: 3, color: '#FCD34D' },
  { top: '42%', left: '10%', size: 3.5, color: '#CBD5E1' },
  { top: '62%', left: '82%', size: 3, color: '#FDE68A' },
  { top: '72%', left: '18%', size: 4, color: '#E2E8F0' },
  { top: '80%', left: '66%', size: 2.5, color: '#FCD34D' },
];

export default function NewYearCelebrationOverlay() {
  const { isNewYearActive, isCelebrationVisible, dismissCelebration } = useNewYearTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const fireworksRef = useRef<NewYearFireworks3DHandle>(null);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [phase, setPhase] = useState<'opening' | 'finale' | 'revealed'>('opening');
  const [burstCount, setBurstCount] = useState(0);
  const [pointerLaunchCount, setPointerLaunchCount] = useState(0);
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const moveThrottleRef = useRef({
    lastTriggerMs: 0,
    lastX: Number.NaN,
    lastY: Number.NaN,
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
    if (isCelebrationVisible) {
      setExiting(false);
      setPointerLaunchCount(0);
      moveThrottleRef.current = {
        lastTriggerMs: 0,
        lastX: Number.NaN,
        lastY: Number.NaN,
      };
      setPhase(reducedMotion || webglUnavailable ? 'revealed' : 'opening');
    }
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [isCelebrationVisible, reducedMotion, webglUnavailable]);

  const handlePhaseChange = useCallback(
    (nextPhase: 'opening' | 'finale' | 'revealed') => {
      setPhase((prev) => {
        if (prev === 'revealed') return 'revealed';
        if (prev === 'finale' && nextPhase === 'opening') return 'finale';
        return nextPhase;
      });
    },
    []
  );

  // Safety reveal timer so 2027 reveal always appears even on slow devices
  useEffect(() => {
    if (!isCelebrationVisible || reducedMotion || webglUnavailable) return;
    const safetyTimer = window.setTimeout(() => {
      setPhase('revealed');
    }, 4500);
    return () => window.clearTimeout(safetyTimer);
  }, [isCelebrationVisible, reducedMotion, webglUnavailable]);

  const launchInteractive = useCallback(
    (clientX: number, clientY: number, mode: 'click' | 'move') => {
      if (reducedMotion || webglUnavailable) {
        setBurstCount((c) => c + 1);
        setPointerLaunchCount((c) => c + 1);
        return;
      }
      fireworksRef.current?.launchAtScreenPoint(clientX, clientY, { mode });
    },
    [reducedMotion, webglUnavailable]
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;

      const now = performance.now();
      moveThrottleRef.current = {
        lastTriggerMs: now,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      launchInteractive(e.clientX, e.clientY, 'click');
    },
    [launchInteractive]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;

      const now = performance.now();
      const isTouch = e.pointerType === 'touch';
      const shouldFire = shouldTriggerPointerFirework({
        nowMs: now,
        lastTriggerMs: moveThrottleRef.current.lastTriggerMs,
        x: e.clientX,
        y: e.clientY,
        lastX: moveThrottleRef.current.lastX,
        lastY: moveThrottleRef.current.lastY,
        minIntervalMs: isTouch ? 85 : 110,
        minDistancePx: isTouch ? 22 : 34,
      });

      if (!shouldFire) return;
      moveThrottleRef.current = {
        lastTriggerMs: now,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      launchInteractive(e.clientX, e.clientY, 'move');
    },
    [launchInteractive]
  );

  const handleStageTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const touch = e.touches[0];
      if (!touch) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;

      const now = performance.now();
      const shouldFire = shouldTriggerPointerFirework({
        nowMs: now,
        lastTriggerMs: moveThrottleRef.current.lastTriggerMs,
        x: touch.clientX,
        y: touch.clientY,
        lastX: moveThrottleRef.current.lastX,
        lastY: moveThrottleRef.current.lastY,
        minIntervalMs: 85,
        minDistancePx: 22,
      });

      if (!shouldFire) return;
      moveThrottleRef.current = {
        lastTriggerMs: now,
        lastX: touch.clientX,
        lastY: touch.clientY,
      };
      launchInteractive(touch.clientX, touch.clientY, 'move');
    },
    [launchInteractive]
  );

  const completeTransition = useCallback(() => {
    dismissCelebration();
    if (location.pathname === '/') {
      navigate('/home');
    }
  }, [dismissCelebration, location.pathname, navigate]);

  const handleExploreFoundarly = useCallback(() => {
    if (exiting) return;
    setExiting(true);

    if (!reducedMotion && !webglUnavailable) {
      fireworksRef.current?.triggerFinaleSalvo();
      exitTimerRef.current = window.setTimeout(() => {
        completeTransition();
      }, 950);
    } else {
      exitTimerRef.current = window.setTimeout(() => {
        completeTransition();
      }, 240);
    }
  }, [exiting, reducedMotion, webglUnavailable, completeTransition]);

  const handleLaunchFinale = useCallback(() => {
    if (reducedMotion || webglUnavailable) {
      setBurstCount((c) => c + 4);
      return;
    }
    fireworksRef.current?.triggerFinaleSalvo();
  }, [reducedMotion, webglUnavailable]);

  const handleSkip = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    dismissCelebration();
  }, [dismissCelebration]);

  if (!isNewYearActive || !isCelebrationVisible) {
    return null;
  }

  const useStaticFallback = reducedMotion || webglUnavailable;

  return (
    <AnimatePresence>
      <motion.div
        key="newyear-celebration-overlay"
        data-testid="newyear-celebration-overlay"
        data-phase={phase}
        data-burst-count={burstCount}
        data-pointer-launches={pointerLaunchCount}
        data-webgl={useStaticFallback ? 'false' : 'true'}
        role="dialog"
        aria-modal="true"
        aria-label="Happy New Year 2027 Celebration"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onTouchMove={handleStageTouchMove}
        initial={{ opacity: 0 }}
        animate={{ opacity: exiting ? 0 : 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: exiting ? 0.72 : 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="fixed inset-0 z-[70] overflow-hidden bg-[#020510] text-[#F7E8C3] select-none cursor-crosshair touch-none"
      >
        {/* Atmospheric midnight radial lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 80% 60% at 50% 42%, rgba(28, 45, 92, 0.32) 0%, rgba(8, 13, 30, 0.42) 48%, rgba(2, 5, 16, 0.88) 100%)',
          }}
        />

        {/* Luminous champagne veil on Explore Foundarly transition */}
        {exiting && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.36, 0] }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-0 z-20"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(244, 213, 141, 0.35), rgba(2, 5, 16, 0.25) 60%, transparent 100%)',
            }}
          />
        )}

        {/* 3D WebGL Fireworks or Graceful Static Fallback */}
        {!useStaticFallback ? (
          <div className="absolute inset-0 z-0">
            <NewYearFireworks3D
              ref={fireworksRef}
              variant="celebration"
              onPhaseChange={handlePhaseChange}
              onBurst={setBurstCount}
              onPointerLaunch={setPointerLaunchCount}
              onWebGLError={() => setWebglUnavailable(true)}
            />
          </div>
        ) : (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 30% 25%, rgba(230, 194, 122, 0.16), transparent 45%), radial-gradient(circle at 72% 28%, rgba(148, 163, 184, 0.14), transparent 42%), radial-gradient(circle at 50% 70%, rgba(212, 175, 55, 0.12), transparent 55%)',
              }}
            />
            {FALLBACK_STARS.map((star, idx) => (
              <span
                key={idx}
                className="absolute rounded-full"
                style={{
                  top: star.top,
                  left: star.left,
                  width: `${star.size}px`,
                  height: `${star.size}px`,
                  backgroundColor: star.color,
                  opacity: 0.75,
                }}
              />
            ))}
          </div>
        )}

        {/* Top Bar: Luxury Foundarly Gala Identity + Skip */}
        <div className="pointer-events-none absolute top-4 inset-x-4 sm:top-6 sm:inset-x-8 z-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm tracking-[0.2em] uppercase text-amber-200/90">
            <span className="font-display font-bold tracking-normal normal-case text-base sm:text-lg text-amber-100">
              Foundarly
            </span>
            <span aria-hidden="true" className="text-amber-300/45">·</span>
            <span className="hidden sm:inline text-slate-300/90">Midnight Gala 2027</span>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            className="pointer-events-auto px-4 py-2 text-xs font-medium tracking-wider uppercase text-slate-200 hover:text-amber-200 border border-amber-200/25 hover:border-amber-200/55 rounded-lg bg-[#050915]/88 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Skip to Site
          </button>
        </div>

        {/* Center Cinematic Reveal with crisp radial readability vignette */}
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center pointer-events-none">
          <AnimatePresence>
            {phase === 'revealed' && (
              <motion.div
                key="newyear-2027-reveal"
                initial={{ opacity: 0, y: 26, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                className="relative max-w-3xl mx-auto flex flex-col items-center px-6 py-8 rounded-3xl"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(2, 5, 16, 0.68) 0%, rgba(2, 5, 16, 0.32) 60%, transparent 82%)',
                }}
              >
                <div className="mb-4 flex items-center gap-3 text-xs sm:text-sm font-medium tracking-[0.26em] uppercase text-slate-200/95">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-amber-300/75" aria-hidden="true" />
                  <span>January 1, 2027 · Midnight Edition</span>
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-amber-300/75" aria-hidden="true" />
                </div>

                <h1
                  className="font-display font-bold tracking-[0.06em] leading-[1.06] text-balance"
                  style={{
                    fontSize: 'clamp(2.35rem, 6vw, 4.75rem)',
                    backgroundImage:
                      'linear-gradient(135deg, #FFFBF0 0%, #F5DA92 36%, #D7A03B 68%, #FAEBBE 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    textShadow: '0 0 42px rgba(230, 194, 122, 0.32)',
                  }}
                >
                  HAPPY NEW YEAR
                </h1>

                <div
                  className="mt-2 font-display font-extrabold tabular-nums tracking-[0.14em]"
                  style={{
                    fontSize: 'clamp(3.75rem, 11vw, 7.75rem)',
                    lineHeight: 0.95,
                    backgroundImage:
                      'linear-gradient(180deg, #FFFFFF 0%, #F7DF9C 42%, #C9962E 85%, #F3E5AB 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    filter: 'drop-shadow(0 6px 28px rgba(230, 194, 122, 0.45))',
                  }}
                >
                  2027
                </div>

                <p className="mt-6 max-w-xl text-sm sm:text-base md:text-lg text-slate-100/95 leading-relaxed font-normal">
                  A landmark year of visionary founders, decisive counsel, and meaningful breakthroughs.
                </p>

                <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5 pointer-events-auto">
                  <button
                    type="button"
                    onClick={handleExploreFoundarly}
                    disabled={exiting}
                    data-testid="explore-foundarly-btn"
                    className="group inline-flex items-center gap-3 px-8 py-4 rounded-xl font-semibold text-sm sm:text-base tracking-wide text-[#070B18] transition-all duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer whitespace-nowrap shadow-[0_0_38px_-4px_rgba(230,194,122,0.82)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#020510] disabled:opacity-80"
                    style={{
                      background:
                        'linear-gradient(135deg, #FFF5CF 0%, #EAC76F 50%, #C6932C 100%)',
                    }}
                  >
                    <Sparkles className="w-4 h-4 text-[#070B18] shrink-0" aria-hidden="true" />
                    <span>{exiting ? 'Entering Foundarly...' : 'Explore Foundarly'}</span>
                    <ArrowRight
                      className="w-4 h-4 text-[#070B18] transition-transform duration-200 group-hover:translate-x-1 shrink-0"
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={handleLaunchFinale}
                    disabled={exiting}
                    className="inline-flex items-center gap-2 px-5 py-4 rounded-xl font-medium text-xs sm:text-sm tracking-wide text-amber-100 border border-amber-200/35 bg-[#070C1D]/88 hover:bg-[#0D1530] hover:border-amber-200/65 transition-all cursor-pointer whitespace-nowrap"
                  >
                    <span>Launch Finale Salvo</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom subtle interaction prompt */}
        <div className="pointer-events-none absolute bottom-5 inset-x-0 z-10 flex justify-center px-4">
          <p className="text-[11px] sm:text-xs tracking-[0.14em] uppercase text-slate-200/85 bg-[#050915]/88 px-4 py-1.5 rounded-lg border border-amber-200/20">
            {phase === 'revealed'
              ? 'Move cursor, click, or drag anywhere to launch 3D fireworks'
              : 'Midnight Celebration · Launching 2027 Finale'}
          </p>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
