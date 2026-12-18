/**
 * Pure Three.js 3D Fireworks Choreography, Interaction Throttling & Physics Math Engine.
 * Decoupled from DOM/WebGL so patterns, trajectories, pointer throttling, and salvo
 * schedules are deterministic and unit-tested.
 */

export type FireworkPattern =
  | 'chrysanthemum'
  | 'peony'
  | 'willow'
  | 'ring'
  | 'double_ring'
  | 'starburst'
  | 'palm'
  | 'brocade'
  | 'heart';

export interface FireworkPalette {
  name: string;
  primaryHex: number;
  secondaryHex: number;
  trailHex: number;
  flashHex: number;
}

export const CELEBRATION_PHASE_TIMINGS = {
  /** Phase 1: full-screen grand midnight fireworks (4 waves + sweeping finale volley at ~4.3s) */
  fireworksFinaleAtSec: 4.3,
  fireworksToGreetingMs: 6900,
  /** Phase 2: luxury midnight gala HAPPY NEW YEAR 2027 invitation reveal over background fireworks */
  greetingDurationMs: 5600,
  /** Phase 3: final celebratory burst + seamless dissolve into Foundarly website */
  exitBurstMs: 1300,
  /** Reduced-motion respectful sequential timings */
  reducedFireworksMs: 1800,
  reducedGreetingMs: 3600,
  reducedExitMs: 520,
} as const;

export const FIREWORK_PALETTES: readonly FireworkPalette[] = [
  {
    name: 'champagne-gold',
    primaryHex: 0xf8e2a6,
    secondaryHex: 0xc9962e,
    trailHex: 0xebd083,
    flashHex: 0xffefc9,
  },
  {
    name: 'platinum-silver',
    primaryHex: 0xf4f7fb,
    secondaryHex: 0x9aa9be,
    trailHex: 0xe0c784,
    flashHex: 0xe6edf5,
  },
  {
    name: 'deep-crimson-gold',
    primaryHex: 0xd9384e,
    secondaryHex: 0x8f1829,
    trailHex: 0xf2d184,
    flashHex: 0xf2a7b2,
  },
  {
    name: 'subtle-emerald-champagne',
    primaryHex: 0x4ca982,
    secondaryHex: 0x165c42,
    trailHex: 0xeed594,
    flashHex: 0x9ed9bf,
  },
  {
    name: 'imperial-gold',
    primaryHex: 0xfff0c4,
    secondaryHex: 0xb47f1f,
    trailHex: 0xf4cf76,
    flashHex: 0xfff7e0,
  },
  {
    name: 'silver-ruby',
    primaryHex: 0xe5ebf2,
    secondaryHex: 0xb02136,
    trailHex: 0xd8d1c2,
    flashHex: 0xecc0c6,
  },
  {
    name: 'champagne-pine',
    primaryHex: 0xf3dca8,
    secondaryHex: 0x217052,
    trailHex: 0xe5ca82,
    flashHex: 0xd2ebdf,
  },
] as const;

/** Deeper pigment-toned palettes for crisp visibility over light ivory surfaces */
export const LIGHT_MODE_FIREWORK_PALETTES: readonly FireworkPalette[] = [
  {
    name: 'burnished-gold',
    primaryHex: 0x9e7319,
    secondaryHex: 0xc2932b,
    trailHex: 0xb38728,
    flashHex: 0xd9be7a,
  },
  {
    name: 'deep-crimson',
    primaryHex: 0x8f1d2e,
    secondaryHex: 0xb52b40,
    trailHex: 0xa12437,
    flashHex: 0xd48b96,
  },
  {
    name: 'forest-green',
    primaryHex: 0x14533d,
    secondaryHex: 0x1f7354,
    trailHex: 0x196348,
    flashHex: 0x7cb09c,
  },
  {
    name: 'slate-silver',
    primaryHex: 0x475569,
    secondaryHex: 0x64748b,
    trailHex: 0x566478,
    flashHex: 0x94a3b8,
  },
] as const;

export const CORE_FIREWORK_PATTERNS: readonly FireworkPattern[] = [
  'chrysanthemum',
  'peony',
  'willow',
  'ring',
  'double_ring',
  'starburst',
  'palm',
  'brocade',
  'heart',
] as const;

export interface BurstParticleSpec {
  vx: number;
  vy: number;
  vz: number;
  useSecondary: boolean;
  speedScale: number;
  trailEnabled: boolean;
  strobe: boolean;
  crackle: boolean;
}

export interface SalvoShellPlan {
  delaySec: number;
  launchX: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  pattern: FireworkPattern;
  paletteIndex: number;
  scale: number;
}

export interface ThrottleOptions {
  /** Minimum ms between move-triggered launches */
  minIntervalMs: number;
  /** Minimum pixel travel distance required between consecutive move-triggered launches */
  minDistancePx: number;
}

/**
 * Pure interaction throttler for continuous mouse movement and touch dragging.
 * Allows instant clicks/taps while keeping move/drag trails silky and smooth
 * without saturating WebGL particles.
 */
export function createInteractionThrottler(options: ThrottleOptions) {
  const minIntervalMs = Math.max(40, options.minIntervalMs);
  const minDistancePx = Math.max(0, options.minDistancePx);
  let lastLaunchMs = -Infinity;
  let lastX = 0;
  let lastY = 0;
  let hasLastPoint = false;

  return {
    shouldTriggerMove(x: number, y: number, nowMs: number): boolean {
      const elapsed = nowMs - lastLaunchMs;
      if (elapsed < minIntervalMs) {
        return false;
      }
      if (hasLastPoint) {
        const dist = Math.hypot(x - lastX, y - lastY);
        if (dist < minDistancePx && elapsed < minIntervalMs * 2.8) {
          return false;
        }
      }
      lastLaunchMs = nowMs;
      lastX = x;
      lastY = y;
      hasLastPoint = true;
      return true;
    },
    recordExplicitBurst(x: number, y: number, nowMs: number): void {
      lastLaunchMs = nowMs;
      lastX = x;
      lastY = y;
      hasLastPoint = true;
    },
    reset(): void {
      lastLaunchMs = -Infinity;
      lastX = 0;
      lastY = 0;
      hasLastPoint = false;
    },
  };
}

/**
 * Generates 3D burst velocity vectors for all firework explosion patterns.
 */
export function generateBurstVectors(
  pattern: FireworkPattern,
  count: number,
  randomFn: () => number = Math.random
): BurstParticleSpec[] {
  const safeCount = Math.max(8, Math.floor(count));
  const specs: BurstParticleSpec[] = [];

  if (pattern === 'heart') {
    const tiltY = (randomFn() - 0.5) * 0.45;
    const cosY = Math.cos(tiltY);
    const sinY = Math.sin(tiltY);
    for (let i = 0; i < safeCount; i++) {
      const t = (Math.PI * 2 * i) / safeCount;
      // Parametric heart normalized into ~[-1, 1]
      const hx = 16 * Math.pow(Math.sin(t), 3) / 16;
      const hy =
        (13 * Math.cos(t) -
          5 * Math.cos(2 * t) -
          2 * Math.cos(3 * t) -
          Math.cos(4 * t)) /
        16;
      const depth = (randomFn() - 0.5) * 0.34;
      const rx = hx * cosY - depth * sinY;
      const rz = hx * sinY + depth * cosY;
      const ringScale = 0.85 + randomFn() * 0.25;
      specs.push({
        vx: rx * ringScale,
        vy: hy * ringScale,
        vz: rz * ringScale,
        useSecondary: i % 3 === 0,
        speedScale: 1.04,
        trailEnabled: i % 2 === 0,
        strobe: i % 4 === 0,
        crackle: i % 9 === 0,
      });
    }
    return specs;
  }

  if (pattern === 'palm') {
    const fronds = 7;
    for (let i = 0; i < safeCount; i++) {
      const frondIdx = i % fronds;
      const baseTheta = (Math.PI * 2 * frondIdx) / fronds + (randomFn() - 0.5) * 0.14;
      const along = (Math.floor(i / fronds) + 0.5) / Math.ceil(safeCount / fronds);
      const elev = 0.22 + (1 - along) * 0.92 + (randomFn() - 0.5) * 0.16;
      const r = 0.5 + along * 0.72 + (randomFn() - 0.5) * 0.1;
      const horiz = Math.cos(elev) * r;
      specs.push({
        vx: Math.cos(baseTheta) * horiz,
        vy: Math.sin(elev) * r,
        vz: Math.sin(baseTheta) * horiz,
        useSecondary: along > 0.72,
        speedScale: 1.08,
        trailEnabled: true,
        strobe: along > 0.78,
        crackle: along > 0.88 && i % 2 === 0,
      });
    }
    return specs;
  }

  if (pattern === 'ring' || pattern === 'double_ring') {
    const tiltX = (randomFn() - 0.5) * 0.9;
    const tiltZ = (randomFn() - 0.5) * 0.9;
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);

    const outerCount = pattern === 'double_ring' ? Math.floor(safeCount * 0.62) : safeCount;
    const innerCount = safeCount - outerCount;

    for (let i = 0; i < outerCount; i++) {
      const angle = (Math.PI * 2 * i) / outerCount + (randomFn() - 0.5) * 0.06;
      const jitter = 0.94 + randomFn() * 0.14;
      const rx = Math.cos(angle) * jitter;
      const ry = (randomFn() - 0.5) * 0.08;
      const rz = Math.sin(angle) * jitter;

      const y1 = ry * cosX - rz * sinX;
      const z1 = ry * sinX + rz * cosX;
      const x2 = rx * cosZ - y1 * sinZ;
      const y2 = rx * sinZ + y1 * cosZ;

      specs.push({
        vx: x2,
        vy: y2,
        vz: z1,
        useSecondary: i % 4 === 0,
        speedScale: 1.08,
        trailEnabled: true,
        strobe: i % 3 === 0,
        crackle: i % 10 === 0,
      });
    }

    for (let i = 0; i < innerCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(innerCount, 1));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 0.5 + randomFn() * 0.16;
      specs.push({
        vx: Math.sin(phi) * Math.cos(theta) * r,
        vy: Math.cos(phi) * r,
        vz: Math.sin(phi) * Math.sin(theta) * r,
        useSecondary: true,
        speedScale: 0.78,
        trailEnabled: true,
        strobe: true,
        crackle: i % 8 === 0,
      });
    }
    return specs;
  }

  if (pattern === 'starburst') {
    const rays = 10;
    for (let i = 0; i < safeCount; i++) {
      const rayIndex = i % rays;
      const baseTheta = (Math.PI * 2 * rayIndex) / rays;
      const basePhi = Math.PI * (0.24 + 0.52 * (rayIndex % 2 === 0 ? 0.34 : 0.66));
      const spread = 0.15;
      const theta = baseTheta + (randomFn() - 0.5) * spread;
      const phi = basePhi + (randomFn() - 0.5) * spread;
      const radial = 0.42 + (i / safeCount) * 0.78 + randomFn() * 0.14;

      specs.push({
        vx: Math.sin(phi) * Math.cos(theta) * radial,
        vy: Math.cos(phi) * radial,
        vz: Math.sin(phi) * Math.sin(theta) * radial,
        useSecondary: rayIndex % 2 === 1,
        speedScale: 1.18,
        trailEnabled: true,
        strobe: i % 2 === 0,
        crackle: i % 9 === 0,
      });
    }
    return specs;
  }

  // Spherical patterns: chrysanthemum, peony, willow, brocade (Fibonacci sphere distribution)
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < safeCount; i++) {
    const y = 1 - (i / Math.max(safeCount - 1, 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (randomFn() - 0.5) * 0.2;

    const radialScale =
      pattern === 'willow'
        ? 0.74 + randomFn() * 0.36
        : pattern === 'brocade'
          ? 0.8 + randomFn() * 0.38
          : pattern === 'chrysanthemum'
            ? 0.88 + randomFn() * 0.24
            : 0.7 + randomFn() * 0.45;

    const x = Math.cos(theta) * radiusAtY * radialScale;
    const z = Math.sin(theta) * radiusAtY * radialScale;
    const sy = y * radialScale;

    specs.push({
      vx: x,
      vy: sy,
      vz: z,
      useSecondary:
        i % 4 === 0 || (pattern === 'peony' && randomFn() > 0.65) || pattern === 'brocade' && i % 2 === 0,
      speedScale:
        pattern === 'willow'
          ? 0.94
          : pattern === 'brocade'
            ? 1.06
            : pattern === 'chrysanthemum'
              ? 1.14
              : 1.0,
      trailEnabled: pattern !== 'peony' || i % 2 === 0,
      strobe: pattern === 'brocade' ? true : pattern === 'chrysanthemum' ? i % 3 === 0 : randomFn() > 0.5,
      crackle: pattern === 'brocade' ? i % 5 === 0 : i % 14 === 0,
    });
  }

  return specs;
}

/**
 * Computes a velocity-aligned streak segment tail coordinate for crisp firework ribbons.
 */
export function computeTrailTail(
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  tailDurationSec: number
): { tx: number; ty: number; tz: number } {
  const scale = Math.max(0.01, tailDurationSec);
  return {
    tx: x - vx * scale,
    ty: y - vy * scale,
    tz: z - vz * scale,
  };
}

/**
 * Maps viewport Normalized Device Coordinates (ndcX, ndcY in [-1, 1]) to 3D sky coordinates.
 */
export function screenNormalizedToWorldTarget(
  ndcX: number,
  ndcY: number,
  halfWidthAtPlane: number = 22,
  halfHeightAtPlane: number = 12.5,
  planeZ: number = -2
): { x: number; y: number; z: number } {
  const clampedX = Math.max(-0.92, Math.min(0.92, ndcX));
  const clampedY = Math.max(-0.65, Math.min(0.88, ndcY));
  return {
    x: clampedX * halfWidthAtPlane,
    y: clampedY * halfHeightAtPlane + 1.5,
    z: planeZ,
  };
}

/**
 * Choreographed 3-wave opening display: fanfare triad, horizon sweep, and towering high-altitude crowns.
 * Every launch is strictly ordered by delaySec across full left/center/right sky width and depth.
 */
export function createOpeningSalvoPlan(): SalvoShellPlan[] {
  return [
    // Wave 1 — Midnight Fanfare (0.0s – 1.25s)
    { delaySec: 0.0, launchX: -16.2, targetX: -14.2, targetY: 5.4, targetZ: -2.2, pattern: 'chrysanthemum', paletteIndex: 0, scale: 1.52 },
    { delaySec: 0.14, launchX: 16.2, targetX: 14.2, targetY: 5.9, targetZ: -2.4, pattern: 'double_ring', paletteIndex: 2, scale: 1.48 },
    { delaySec: 0.3, launchX: 0.0, targetX: 0.0, targetY: 7.5, targetZ: -1.1, pattern: 'brocade', paletteIndex: 4, scale: 1.72 },
    { delaySec: 0.52, launchX: -8.6, targetX: -7.6, targetY: 7.8, targetZ: -1.8, pattern: 'willow', paletteIndex: 1, scale: 1.46 },
    { delaySec: 0.72, launchX: 8.8, targetX: 7.8, targetY: 7.4, targetZ: -1.9, pattern: 'starburst', paletteIndex: 3, scale: 1.44 },
    { delaySec: 0.96, launchX: -19.2, targetX: -17.4, targetY: 3.1, targetZ: -3.2, pattern: 'palm', paletteIndex: 2, scale: 1.42 },
    { delaySec: 1.18, launchX: 19.0, targetX: 17.2, targetY: 3.3, targetZ: -3.0, pattern: 'palm', paletteIndex: 6, scale: 1.42 },

    // Wave 2 — Sweeping Harbor Cascade (1.45s – 2.75s)
    { delaySec: 1.48, launchX: -15.5, targetX: -13.8, targetY: 6.4, targetZ: -2.6, pattern: 'willow', paletteIndex: 0, scale: 1.48 },
    { delaySec: 1.66, launchX: -10.0, targetX: -8.8, targetY: 5.2, targetZ: -2.0, pattern: 'peony', paletteIndex: 5, scale: 1.42 },
    { delaySec: 1.84, launchX: -4.4, targetX: -3.8, targetY: 7.2, targetZ: -1.4, pattern: 'double_ring', paletteIndex: 4, scale: 1.54 },
    { delaySec: 2.02, launchX: 1.8, targetX: 1.5, targetY: 4.8, targetZ: -1.8, pattern: 'chrysanthemum', paletteIndex: 2, scale: 1.46 },
    { delaySec: 2.2, launchX: 7.4, targetX: 6.6, targetY: 6.9, targetZ: -2.1, pattern: 'ring', paletteIndex: 3, scale: 1.48 },
    { delaySec: 2.38, launchX: 13.0, targetX: 11.8, targetY: 5.5, targetZ: -2.5, pattern: 'brocade', paletteIndex: 0, scale: 1.52 },
    { delaySec: 2.58, launchX: 18.2, targetX: 16.4, targetY: 6.8, targetZ: -3.2, pattern: 'starburst', paletteIndex: 1, scale: 1.44 },

    // Wave 3 — Towering Royal Crowns & Anticipation Build (2.88s – 4.08s)
    { delaySec: 2.9, launchX: -12.4, targetX: -11.4, targetY: 7.9, targetZ: -2.0, pattern: 'brocade', paletteIndex: 4, scale: 1.62 },
    { delaySec: 3.12, launchX: 12.6, targetX: 11.6, targetY: 7.7, targetZ: -2.1, pattern: 'brocade', paletteIndex: 5, scale: 1.6 },
    { delaySec: 3.36, launchX: -5.4, targetX: -4.6, targetY: 4.2, targetZ: -2.6, pattern: 'willow', paletteIndex: 6, scale: 1.5 },
    { delaySec: 3.56, launchX: 5.8, targetX: 4.8, targetY: 4.5, targetZ: -2.5, pattern: 'double_ring', paletteIndex: 2, scale: 1.5 },
    { delaySec: 3.78, launchX: -16.8, targetX: -15.6, targetY: 4.8, targetZ: -3.4, pattern: 'chrysanthemum', paletteIndex: 1, scale: 1.46 },
    { delaySec: 3.92, launchX: 16.8, targetX: 15.6, targetY: 4.9, targetZ: -3.4, pattern: 'chrysanthemum', paletteIndex: 3, scale: 1.46 },
    { delaySec: 4.08, launchX: 0.0, targetX: 0.0, targetY: 8.6, targetZ: -1.4, pattern: 'willow', paletteIndex: 0, scale: 1.68 },
  ];
}

/**
 * Wave 4 — Grand Midnight Finale: multi-tiered synchronized wall of gold, champagne,
 * silver, deep crimson, and subtle emerald crowns spanning the entire horizon.
 */
export function createFinaleSalvoPlan(baseDelaySec: number = 0): SalvoShellPlan[] {
  return [
    // Tier 1: Flanking golden & silver willow curtains
    { delaySec: baseDelaySec + 0.0, launchX: -19.0, targetX: -17.2, targetY: 5.6, targetZ: -2.8, pattern: 'willow', paletteIndex: 0, scale: 1.58 },
    { delaySec: baseDelaySec + 0.04, launchX: 19.0, targetX: 17.2, targetY: 5.8, targetZ: -2.8, pattern: 'willow', paletteIndex: 1, scale: 1.58 },
    { delaySec: baseDelaySec + 0.1, launchX: -12.8, targetX: -11.6, targetY: 7.4, targetZ: -2.2, pattern: 'double_ring', paletteIndex: 2, scale: 1.54 },
    { delaySec: baseDelaySec + 0.14, launchX: 12.8, targetX: 11.6, targetY: 7.5, targetZ: -2.2, pattern: 'double_ring', paletteIndex: 3, scale: 1.54 },

    // Tier 2: High mid-sky crimson, champagne & emerald symmetry
    { delaySec: baseDelaySec + 0.24, launchX: -6.8, targetX: -6.0, targetY: 8.6, targetZ: -1.6, pattern: 'starburst', paletteIndex: 5, scale: 1.58 },
    { delaySec: baseDelaySec + 0.28, launchX: 6.8, targetX: 6.0, targetY: 8.4, targetZ: -1.6, pattern: 'starburst', paletteIndex: 6, scale: 1.58 },
    { delaySec: baseDelaySec + 0.4, launchX: -14.8, targetX: -13.6, targetY: 2.8, targetZ: -3.2, pattern: 'palm', paletteIndex: 4, scale: 1.45 },
    { delaySec: baseDelaySec + 0.44, launchX: 14.8, targetX: 13.6, targetY: 3.0, targetZ: -3.2, pattern: 'palm', paletteIndex: 0, scale: 1.45 },

    // Tier 3: Towering Imperial Crescendo
    { delaySec: baseDelaySec + 0.62, launchX: -9.5, targetX: -8.6, targetY: 5.4, targetZ: -1.8, pattern: 'brocade', paletteIndex: 1, scale: 1.62 },
    { delaySec: baseDelaySec + 0.66, launchX: 9.5, targetX: 8.6, targetY: 5.6, targetZ: -1.8, pattern: 'brocade', paletteIndex: 2, scale: 1.62 },
    { delaySec: baseDelaySec + 0.82, launchX: -3.4, targetX: -3.0, targetY: 7.8, targetZ: -1.3, pattern: 'chrysanthemum', paletteIndex: 4, scale: 1.68 },
    { delaySec: baseDelaySec + 0.86, launchX: 3.4, targetX: 3.0, targetY: 7.8, targetZ: -1.3, pattern: 'chrysanthemum', paletteIndex: 3, scale: 1.68 },

    // Crown Burst: monumental center gold brocade + wide flanking ring echoes
    { delaySec: baseDelaySec + 1.05, launchX: 0.0, targetX: 0.0, targetY: 6.9, targetZ: -0.7, pattern: 'brocade', paletteIndex: 4, scale: 1.88 },
    { delaySec: baseDelaySec + 1.18, launchX: -16.4, targetX: -15.0, targetY: 6.8, targetZ: -2.4, pattern: 'ring', paletteIndex: 0, scale: 1.5 },
    { delaySec: baseDelaySec + 1.22, launchX: 16.4, targetX: 15.0, targetY: 6.8, targetZ: -2.4, pattern: 'ring', paletteIndex: 1, scale: 1.5 },
    { delaySec: baseDelaySec + 1.38, launchX: 0.0, targetX: 0.0, targetY: 4.5, targetZ: -1.9, pattern: 'willow', paletteIndex: 0, scale: 1.66 },
  ];
}
