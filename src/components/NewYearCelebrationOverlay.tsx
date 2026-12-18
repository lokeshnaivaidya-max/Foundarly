import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworks3D, {
  NewYearFireworks3DHandle,
} from '@/components/NewYearFireworks3D';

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
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Reset choreography whenever overlay opens
  useEffect(() => {
    if (isCelebrationVisible) {
      setExiting(false);
      setPhase(reducedMotion || webglUnavailable ? 'revealed' : 'opening');
    }
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [isCelebrationVisible, reducedMotion, webglUnavailable]);

  // Strictly monotonic phase progression so the reveal never unmounts once displayed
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

  // Safety reveal timer so the 2027 reveal always appears even on slow software WebGL
  useEffect(() => {
    if (!isCelebrationVisible || reducedMotion || webglUnavailable) return;
    const safetyTimer = window.setTimeout(() => {
      setPhase('revealed');
    }, 5200);
    return () => window.clearTimeout(safetyTimer);
  }, [isCelebrationVisible, reducedMotion, webglUnavailable]);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Do not double-fire when clicking buttons inside the stage
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;

      if (reducedMotion || webglUnavailable) {
        setBurstCount((c) => c + 1);
        return;
      }
      fireworksRef.current?.launchAtScreenPoint(e.clientX, e.clientY);
    },
    [reducedMotion, webglUnavailable]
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
      }, 900);
    } else {
      exitTimerRef.current = window.setTimeout(() => {
        completeTransition();
      }, 220);
    }
  }, [exiting, reducedMotion, webglUnavailable, completeTransition]);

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
        data-webgl={useStaticFallback ? 'false' : 'true'}
        role="dialog"
        aria-modal="true"
        aria-label="Happy New Year 2027 Celebration"
        onPointerDown={handleStagePointerDown}
        initial={{ opacity: 0 }}
        animate={{ opacity: exiting ? 0 : 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: exiting ? 0.65 : 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="fixed inset-0 z-[70] overflow-hidden bg-[#030612] text-[#F7E8C3] select-none cursor-crosshair"
      >
        {/* Atmospheric midnight radial lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 78% 58% at 50% 42%, rgba(28, 45, 92, 0.38) 0%, rgba(10, 16, 36, 0.45) 48%, rgba(3, 6, 18, 0.92) 100%)',
          }}
        />

        {/* 3D WebGL Fireworks or Graceful Static Fallback */}
        {!useStaticFallback ? (
          <div className="absolute inset-0 z-0">
            <NewYearFireworks3D
              ref={fireworksRef}
              onPhaseChange={handlePhaseChange}
              onBurst={setBurstCount}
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

        {/* Top-right Skip affordance */}
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
          <button
            type="button"
            onClick={handleSkip}
            className="px-4 py-2 text-xs font-medium tracking-wider uppercase text-slate-300 hover:text-amber-200 border border-amber-200/20 hover:border-amber-200/45 rounded-lg bg-[#070B19]/85 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Skip to Site
          </button>
        </div>

        {/* Center Cinematic Reveal */}
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center pointer-events-none">
          <AnimatePresence>
            {phase === 'revealed' && (
              <motion.div
                key="newyear-2027-reveal"
                initial={{ opacity: 0, y: 24, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                className="max-w-3xl mx-auto flex flex-col items-center"
              >
                {/* Unboxed luxury edition crest */}
                <div className="mb-5 flex items-center gap-3 text-xs sm:text-sm font-medium tracking-[0.26em] uppercase text-slate-300">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-amber-300/70" aria-hidden="true" />
                  <span>Foundarly Midnight Celebration</span>
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-amber-300/70" aria-hidden="true" />
                </div>

                {/* Golden Glowing Display Typography */}
                <h1
                  className="font-display font-bold tracking-[0.06em] leading-[1.06] text-balance"
                  style={{
                    fontSize: 'clamp(2.35rem, 6vw, 4.75rem)',
                    backgroundImage:
                      'linear-gradient(135deg, #FFF8E1 0%, #F4D58D 35%, #D9A441 68%, #F8E7B9 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    textShadow: '0 0 38px rgba(230, 194, 122, 0.28)',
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
                    filter: 'drop-shadow(0 6px 28px rgba(230, 194, 122, 0.4))',
                  }}
                >
                  2027
                </div>

                <p className="mt-6 max-w-xl text-sm sm:text-base md:text-lg text-slate-200/90 leading-relaxed font-normal">
                  A new year of visionary leadership, strategic clarity, and meaningful connections.
                </p>

                {/* Primary Explore Foundarly CTA */}
                <div className="mt-9 pointer-events-auto">
                  <button
                    type="button"
                    onClick={handleExploreFoundarly}
                    disabled={exiting}
                    data-testid="explore-foundarly-btn"
                    className="group inline-flex items-center gap-3 px-8 py-4 rounded-xl font-semibold text-sm sm:text-base tracking-wide text-[#070B18] transition-all duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer whitespace-nowrap shadow-[0_0_36px_-6px_rgba(230,194,122,0.75)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#030612] disabled:opacity-80"
                    style={{
                      background:
                        'linear-gradient(135deg, #FFF3C4 0%, #E7C36A 50%, #C6932C 100%)',
                    }}
                  >
                    <Sparkles className="w-4 h-4 text-[#070B18] shrink-0" aria-hidden="true" />
                    <span>{exiting ? 'Entering Foundarly...' : 'Explore Foundarly'}</span>
                    <ArrowRight
                      className="w-4 h-4 text-[#070B18] transition-transform duration-200 group-hover:translate-x-1 shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom subtle interaction prompt */}
        <div className="pointer-events-none absolute bottom-5 inset-x-0 z-10 flex justify-center px-4">
          <p className="text-[11px] sm:text-xs tracking-[0.14em] uppercase text-slate-300/80 bg-[#060A17]/80 px-4 py-1.5 rounded-lg border border-amber-200/15">
            {phase === 'revealed'
              ? 'Click or tap anywhere in the sky to launch fireworks'
              : 'Midnight Celebration · Launching 2027 Finale'}
          </p>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
