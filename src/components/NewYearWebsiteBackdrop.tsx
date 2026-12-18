import { useEffect, useRef, useState } from 'react';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';
import NewYearFireworks3D, { NewYearFireworks3DHandle } from '@/components/NewYearFireworks3D';
import { shouldTriggerPointerFirework } from '@/utils/fireworksEngine';

const IGNORE_INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
const INTERACTIVE_CLICK_IGNORE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [contenteditable="true"]';

export default function NewYearWebsiteBackdrop() {
  const { isNewYearActive, isCelebrationVisible } = useNewYearTheme();
  const fireworksRef = useRef<NewYearFireworks3DHandle | null>(null);
  const lastMoveMsRef = useRef<number>(0);
  const lastPointRef = useRef<{ x: number; y: number }>({
    x: Number.NaN,
    y: Number.NaN,
  });

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isEnabled = isNewYearActive && !isCelebrationVisible;

  useEffect(() => {
    if (!isEnabled || prefersReducedMotion || webglFailed) return;

    const handlePointerMove = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(IGNORE_INPUT_SELECTOR)) return;

      const isTouch = event.pointerType === 'touch' || event.pointerType === 'pen';
      const now = performance.now();

      if (
        shouldTriggerPointerFirework({
          nowMs: now,
          lastTriggerMs: lastMoveMsRef.current,
          x: event.clientX,
          y: event.clientY,
          lastX: lastPointRef.current.x,
          lastY: lastPointRef.current.y,
          minIntervalMs: isTouch ? 130 : 175,
          minDistancePx: isTouch ? 36 : 56,
        })
      ) {
        lastMoveMsRef.current = now;
        lastPointRef.current = { x: event.clientX, y: event.clientY };
        fireworksRef.current?.launchAtScreenPoint(event.clientX, event.clientY, {
          mode: 'move',
        });
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(INTERACTIVE_CLICK_IGNORE_SELECTOR)) return;

      lastMoveMsRef.current = performance.now();
      lastPointRef.current = { x: event.clientX, y: event.clientY };
      fireworksRef.current?.launchAtScreenPoint(event.clientX, event.clientY, {
        mode: 'click',
      });
    };

    const handleTouchMove = (event: TouchEvent) => {
      const touch = event.touches?.[0];
      if (!touch) return;
      const target = event.target;
      if (target instanceof Element && target.closest(IGNORE_INPUT_SELECTOR)) return;

      const now = performance.now();
      if (
        shouldTriggerPointerFirework({
          nowMs: now,
          lastTriggerMs: lastMoveMsRef.current,
          x: touch.clientX,
          y: touch.clientY,
          lastX: lastPointRef.current.x,
          lastY: lastPointRef.current.y,
          minIntervalMs: 130,
          minDistancePx: 34,
        })
      ) {
        lastMoveMsRef.current = now;
        lastPointRef.current = { x: touch.clientX, y: touch.clientY };
        fireworksRef.current?.launchAtScreenPoint(touch.clientX, touch.clientY, {
          mode: 'move',
        });
      }
    };

    const handleSalvoEvent = () => {
      fireworksRef.current?.triggerFinaleSalvo();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('foundarly:launch-salvo', handleSalvoEvent);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('foundarly:launch-salvo', handleSalvoEvent);
    };
  }, [isEnabled, prefersReducedMotion, webglFailed]);

  if (!isEnabled) return null;

  return (
    <div
      data-testid="newyear-website-backdrop"
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#020510]"
      style={{
        background:
          'radial-gradient(ellipse 110% 70% at 50% 0%, #0C1530 0%, #050918 52%, #020510 100%)',
      }}
    >
      {/* Subtle champagne ambient skylight halo */}
      <div
        className="absolute -top-32 left-1/2 -translate-x-1/2 w-[960px] h-[440px] rounded-full opacity-45"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(243, 210, 122, 0.14) 0%, rgba(201, 150, 46, 0.04) 48%, transparent 74%)',
        }}
      />

      {!prefersReducedMotion && !webglFailed ? (
        <NewYearFireworks3D
          ref={fireworksRef}
          variant="ambient"
          onWebGLError={() => setWebglFailed(true)}
          className="w-full h-full"
        />
      ) : (
        <div
          className="w-full h-full opacity-55"
          style={{
            backgroundImage:
              'radial-gradient(1.5px 1.5px at 14% 22%, rgba(243,210,122,0.8) 50%, transparent 100%), radial-gradient(1px 1px at 78% 18%, rgba(226,232,240,0.75) 50%, transparent 100%), radial-gradient(1.5px 1.5px at 42% 64%, rgba(243,210,122,0.65) 50%, transparent 100%), radial-gradient(1px 1px at 88% 72%, rgba(226,232,240,0.7) 50%, transparent 100%)',
          }}
        />
      )}
    </div>
  );
}
