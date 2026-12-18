import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworks3D, {
  NewYearFireworks3DHandle,
} from '@/components/NewYearFireworks3D';
import {
  CELEBRATION_PHASE_TIMINGS,
  createInteractionThrottler,
} from '@/utils/fireworksEngine';

export type CelebrationSequencePhase = 'fireworks' | 'new-year-greeting' | 'main-website';

const GALA_EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Architectural stepped Art Deco corner finial inspired by luxury engraved gala invitations.
 * Strictly geometric gold hairlines with subtle deep-crimson & forest-emerald enamel inlays.
 */
function GalaCornerFinial({
  position,
}: {
  position: 'tl' | 'tr' | 'bl' | 'br';
}) {
  const transform =
    position === 'tl'
      ? undefined
      : position === 'tr'
        ? 'scaleX(-1)'
        : position === 'bl'
          ? 'scaleY(-1)'
          : 'scale(-1, -1)';

  const posClass =
    position === 'tl'
      ? 'top-0 left-0'
      : position === 'tr'
        ? 'top-0 right-0'
        : position === 'bl'
          ? 'bottom-0 left-0'
          : 'bottom-0 right-0';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 88 88"
      fill="none"
      style={{ transform }}
      className={`pointer-events-none absolute ${posClass} h-12 w-12 sm:h-20 sm:w-20`}
    >
      {/* Outer stepped architectural gold rail */}
      <path
        d="M2 86V14L14 2H86"
        stroke="rgba(224, 190, 110, 0.86)"
        strokeWidth="1.2"
      />
      {/* Recessed inner champagne hairline */}
      <path
        d="M11 86V22L22 11H86"
        stroke="rgba(246, 229, 184, 0.44)"
        strokeWidth="0.9"
      />
      {/* Corner diagonal miter brace */}
      <path
        d="M2 24H11M24 2V11"
        stroke="rgba(224, 190, 110, 0.65)"
        strokeWidth="0.9"
      />
      <path
        d="M19 19L30 30"
        stroke="rgba(224, 190, 110, 0.48)"
        strokeWidth="0.9"
      />
      {/* Subtle deep-crimson & forest-emerald enamel micro-inlays */}
      <rect
        x="4.5"
        y="4.5"
        width="5"
        height="5"
        transform="rotate(45 7 7)"
        fill="#8E1E30"
        stroke="rgba(244, 219, 152, 0.78)"
        strokeWidth="0.7"
      />
      <rect
        x="29"
        y="29"
        width="4"
        height="4"
        transform="rotate(45 31 31)"
        fill="#1B6649"
        stroke="rgba(224, 190, 110, 0.65)"
        strokeWidth="0.6"
      />
    </svg>
  );
}

/**
 * Engraved top/bottom center cartouche medallion — pure fine drafting geometry.
 */
function GalaCenterCartouche({ flipped = false }: { flipped?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 180 28"
      fill="none"
      style={flipped ? { transform: 'scaleY(-1)' } : undefined}
      className="h-5 w-32 sm:h-7 sm:w-44 shrink-0"
    >
      <path
        d="M0 14H56M124 14H180"
        stroke="rgba(224, 190, 110, 0.56)"
        strokeWidth="0.9"
      />
      <path
        d="M52 14C66 14 74 4 90 4C106 4 114 14 128 14C114 14 106 24 90 24C74 24 66 14 52 14Z"
        stroke="rgba(232, 199, 122, 0.72)"
        strokeWidth="0.9"
        fill="rgba(5, 9, 22, 0.6)"
      />
      <path
        d="M72 14L90 7L108 14L90 21L72 14Z"
        stroke="rgba(246, 229, 184, 0.48)"
        strokeWidth="0.8"
      />
      <rect
        x="86.5"
        y="10.5"
        width="7"
        height="7"
        transform="rotate(45 90 14)"
        fill={flipped ? '#1B6649' : '#8E1E30'}
        stroke="rgba(244, 219, 152, 0.9)"
        strokeWidth="0.8"
      />
    </svg>
  );
}

/**
 * Strictly sequential 3-phase New Year 2027 opening experience:
 *   1. 'fireworks'         — Grand midnight harbor fireworks ONLY (no text, no buttons, no skip, no nav)
 *   2. 'new-year-greeting' — Luxury black-tie gala invitation reveal for HAPPY NEW YEAR 2027
 *   3. 'main-website'      — Final celebratory salvo + seamless dissolve onto the original Foundarly site
 */
export default function NewYearCelebrationOverlay() {
  const { isNewYearActive, isCelebrationVisible, dismissCelebration } = useNewYearTheme();
  const fireworksRef = useRef<NewYearFireworks3DHandle>(null);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [phase, setPhase] = useState<CelebrationSequencePhase>('fireworks');
  const [burstCount, setBurstCount] = useState(0);
  const [launchCount, setLaunchCount] = useState(0);
  const moveBurstToggleRef = useRef(false);

  const moveThrottler = useMemo(
    () =>
      createInteractionThrottler({
        minIntervalMs: 110,
        minDistancePx: 32,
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

  const completeTransition = useCallback(() => {
    dismissCelebration();
  }, [dismissCelebration]);

  // Strict state-driven 3-phase sequence timers (reset cleanly every time celebration opens/replays)
  useEffect(() => {
    if (!isNewYearActive || !isCelebrationVisible) return;

    setPhase('fireworks');
    moveThrottler.reset();

    const useReducedSeq = reducedMotion || webglUnavailable;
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
  }, [isNewYearActive, isCelebrationVisible, reducedMotion, webglUnavailable, moveThrottler, completeTransition]);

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
      aria-label={
        phase === 'fireworks'
          ? 'New Year 2027 Fireworks Show'
          : 'Happy New Year 2027'
      }
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      initial={{ opacity: 1 }}
      animate={{ opacity: isExiting ? 0 : 1 }}
      transition={{ duration: isExiting ? 1.05 : 0.35, ease: [0.22, 1, 0.36, 1] }}
      style={{ touchAction: 'none' }}
      className="fixed inset-0 z-[80] overflow-hidden bg-[#02050E] text-[#F7EED8] select-none cursor-crosshair"
    >
      {/* Subtle cinematic midnight vignette framing the outer edge of the harbor vista */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            'radial-gradient(ellipse 92% 84% at 50% 48%, transparent 50%, rgba(2, 4, 11, 0.56) 100%)',
        }}
      />

      {/* Full-Screen 3D WebGL Grand Midnight Fireworks, Sky Illumination & Water Reflections */}
      {!useStaticFallback ? (
        <div className="pointer-events-none absolute inset-0 z-0">
          <NewYearFireworks3D
            ref={fireworksRef}
            mode="celebration"
            themeMode="dark"
            softenCadence={phase === 'new-year-greeting'}
            onBurst={setBurstCount}
            onLaunch={setLaunchCount}
            onWebGLError={() => setWebglUnavailable(true)}
          />
        </div>
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, #02050E 0%, #091229 66%, #131B30 85%, #060B18 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 22% 28%, rgba(201, 150, 46, 0.24), transparent 36%), radial-gradient(circle at 78% 24%, rgba(142, 30, 48, 0.22), transparent 38%), radial-gradient(circle at 52% 62%, rgba(27, 102, 73, 0.18), transparent 44%)',
            }}
          />
        </div>
      )}

      {/* PHASE 2 ONLY — Luxury Midnight Gala Invitation Composition (absent during Phase 1) */}
      <AnimatePresence>
        {phase === 'new-year-greeting' && (
          <motion.div
            key="phase-2-new-year-greeting"
            data-testid="newyear-greeting-phase"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.04 }}
            transition={{ duration: 0.95, ease: GALA_EASE }}
            className="pointer-events-none relative z-10 flex h-full w-full items-center justify-center px-5 py-8 sm:px-10"
          >
            {/* Feathered twilight atmospheric scrim so text shines while outer fireworks stay vivid */}
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1.1, ease: GALA_EASE }}
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 62% 58% at 50% 50%, rgba(3, 6, 16, 0.80) 0%, rgba(4, 8, 21, 0.48) 54%, transparent 86%)',
              }}
            />

            {/* Soft warm champagne backlight halo behind the engraved invitation */}
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.88 }}
              animate={{ opacity: 0.26, scale: 1 }}
              transition={{ duration: 1.45, ease: GALA_EASE }}
              className="pointer-events-none absolute h-[340px] w-[340px] sm:h-[520px] sm:w-[760px] rounded-full"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(235, 198, 114, 0.42) 0%, rgba(142, 30, 48, 0.14) 42%, transparent 72%)',
              }}
            />

            {/* Architectural Double-Hairline Gala Invitation Frame */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 1.05, ease: GALA_EASE }}
              className="relative w-full max-w-[820px] px-7 py-10 sm:px-16 sm:py-14"
              style={{
                background:
                  'linear-gradient(180deg, rgba(6, 11, 26, 0.62) 0%, rgba(4, 8, 20, 0.72) 52%, rgba(6, 10, 24, 0.62) 100%)',
                boxShadow:
                  '0 32px 90px -24px rgba(0, 0, 0, 0.88), inset 0 1px 0 rgba(246, 229, 184, 0.14), inset 0 -1px 0 rgba(224, 190, 110, 0.12)',
              }}
            >
              {/* Continuous crisp double-hairline perimeter rails tucked cleanly between corner finials */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[2px] border border-[#E0BE6E]/55"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[11px] border border-[#F6E5B8]/26"
              />

              {/* Four engraved Art Deco stepped corner finials with crimson & evergreen enamel inlays */}
              <GalaCornerFinial position="tl" />
              <GalaCornerFinial position="tr" />
              <GalaCornerFinial position="bl" />
              <GalaCornerFinial position="br" />

              {/* Inner Gala Typographic Composition */}
              <div className="relative flex flex-col items-center text-center">
                {/* Top engraved geometric cartouche */}
                <motion.div
                  initial={{ opacity: 0, scaleX: 0.72 }}
                  animate={{ opacity: 1, scaleX: 1 }}
                  transition={{ duration: 0.9, delay: 0.1, ease: GALA_EASE }}
                  className="mb-5 sm:mb-6 flex w-full items-center justify-center"
                >
                  <GalaCenterCartouche />
                </motion.div>

                {/* Roman numeral midnight date line */}
                <motion.p
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.85, delay: 0.22, ease: GALA_EASE }}
                  className="text-xs sm:text-[13px] font-medium tracking-[0.3em] text-[#F1E2BE]"
                  style={{ fontFamily: '"Cinzel", "Playfair Display", Georgia, serif' }}
                >
                  I &nbsp;&middot;&nbsp; I &nbsp;&middot;&nbsp; MMXXVII
                </motion.p>

                {/* Composed HAPPY NEW YEAR display heading in engraved antique gold */}
                <motion.h1
                  initial={{ opacity: 0, y: 12, letterSpacing: '0.32em' }}
                  animate={{ opacity: 1, y: 0, letterSpacing: '0.2em' }}
                  transition={{ duration: 1.15, delay: 0.3, ease: GALA_EASE }}
                  className="mt-4 sm:mt-5 font-medium leading-[1.22] text-balance"
                  style={{
                    fontFamily: '"Cinzel", "Playfair Display", Georgia, serif',
                    fontSize: 'clamp(1.25rem, 3.3vw, 2.55rem)',
                    backgroundImage:
                      'linear-gradient(135deg, #FFFBF0 0%, #F3D999 36%, #C89631 72%, #F9EAC2 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    filter:
                      'drop-shadow(0 2px 10px rgba(2, 5, 14, 0.92)) drop-shadow(0 0 24px rgba(224, 190, 110, 0.25))',
                  }}
                >
                  HAPPY NEW YEAR
                </motion.h1>

                {/* Sculpted double-plate 2027 centerpiece flanked by architectural wing rules */}
                <div className="mt-2 sm:mt-3 flex w-full items-center justify-center gap-3 sm:gap-7">
                  {/* Left tapered double wing rule */}
                  <motion.div
                    aria-hidden="true"
                    initial={{ scaleX: 0, opacity: 0 }}
                    animate={{ scaleX: 1, opacity: 1 }}
                    transition={{ duration: 0.9, delay: 0.44, ease: GALA_EASE }}
                    className="hidden sm:flex flex-1 flex-col gap-[5px] origin-right"
                  >
                    <span className="h-[1px] w-full bg-gradient-to-r from-transparent via-[#9B283A]/75 to-[#E0BE6E]" />
                    <span className="h-[1px] w-full bg-gradient-to-r from-transparent via-[#E0BE6E]/50 to-[#F6E5B8]/60" />
                  </motion.div>

                  {/* Layered engraved 2027 numerals with slow candlelight sheen */}
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92, y: 12 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ duration: 1.1, delay: 0.42, ease: GALA_EASE }}
                    className="relative inline-block tabular-nums select-none"
                    style={{
                      fontFamily: '"Playfair Display", Georgia, serif',
                      fontSize: 'clamp(4.4rem, 15.2vw, 9.8rem)',
                      fontWeight: 700,
                      lineHeight: 0.94,
                      letterSpacing: '0.12em',
                    }}
                  >
                    {/* Back engraved letterpress outline plate */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        transform: 'translate(3px, 4px)',
                        color: 'transparent',
                        WebkitTextStroke: '1px rgba(224, 190, 110, 0.34)',
                      }}
                    >
                      2027
                    </span>

                    {/* Primary brushed champagne-platinum-gold numeral face */}
                    <span
                      className="relative inline-block"
                      style={{
                        backgroundImage:
                          'linear-gradient(178deg, #FFFFFF 0%, #E7ECF2 20%, #F4D892 48%, #B98422 82%, #FBEFC9 100%)',
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        color: 'transparent',
                        filter:
                          'drop-shadow(0 8px 22px rgba(2, 4, 12, 0.95)) drop-shadow(0 4px 32px rgba(224, 190, 110, 0.36))',
                      }}
                    >
                      2027
                    </span>

                    {/* Single slow specular light sheen sweep across the embossed foil */}
                    {!reducedMotion && (
                      <motion.span
                        aria-hidden="true"
                        initial={{ backgroundPosition: '200% 0' }}
                        animate={{ backgroundPosition: '-100% 0' }}
                        transition={{
                          duration: 2.35,
                          delay: 0.95,
                          ease: [0.25, 0.46, 0.45, 0.94],
                        }}
                        className="pointer-events-none absolute inset-0"
                        style={{
                          backgroundImage:
                            'linear-gradient(110deg, transparent 32%, rgba(255, 253, 240, 0.88) 48%, rgba(255, 245, 204, 0.45) 54%, transparent 68%)',
                          backgroundSize: '260% 100%',
                          backgroundRepeat: 'no-repeat',
                          WebkitBackgroundClip: 'text',
                          backgroundClip: 'text',
                          color: 'transparent',
                        }}
                      >
                        2027
                      </motion.span>
                    )}
                  </motion.div>

                  {/* Right tapered double wing rule */}
                  <motion.div
                    aria-hidden="true"
                    initial={{ scaleX: 0, opacity: 0 }}
                    animate={{ scaleX: 1, opacity: 1 }}
                    transition={{ duration: 0.9, delay: 0.44, ease: GALA_EASE }}
                    className="hidden sm:flex flex-1 flex-col gap-[5px] origin-left"
                  >
                    <span className="h-[1px] w-full bg-gradient-to-l from-transparent via-[#237555]/75 to-[#E0BE6E]" />
                    <span className="h-[1px] w-full bg-gradient-to-l from-transparent via-[#E0BE6E]/50 to-[#F6E5B8]/60" />
                  </motion.div>
                </div>

                {/* Delicate closing editorial whisper */}
                <motion.p
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.95, delay: 0.72, ease: GALA_EASE }}
                  className="mt-4 sm:mt-6 text-lg sm:text-[1.45rem] italic tracking-[0.06em] text-[#EFE4CB]/92"
                  style={{
                    fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif',
                    textShadow: '0 2px 12px rgba(2, 5, 14, 0.85)',
                  }}
                >
                  Here is to a luminous year ahead
                </motion.p>

                {/* Bottom engraved geometric cartouche */}
                <motion.div
                  initial={{ opacity: 0, scaleX: 0.72 }}
                  animate={{ opacity: 1, scaleX: 1 }}
                  transition={{ duration: 0.9, delay: 0.82, ease: GALA_EASE }}
                  className="mt-5 sm:mt-6 flex w-full items-center justify-center"
                >
                  <GalaCenterCartouche flipped />
                </motion.div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
