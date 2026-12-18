/**
 * Pure Three.js 3D Fireworks Choreography & Physics Math Engine
 * Decoupled from DOM/WebGL so patterns, trajectories, and salvo schedules
 * are deterministic and unit-tested.
 */

export type FireworkPattern =
  | 'chrysanthemum'
  | 'peony'
  | 'willow'
  | 'ring'
  | 'double_ring'
  | 'starburst';

export interface FireworkPalette {
  name: string;
  primaryHex: number;
  secondaryHex: number;
  trailHex: number;
}

export const FIREWORK_PALETTES: readonly FireworkPalette[] = [
  {
    name: 'champagne-gold',
    primaryHex: 0xffe9a3,
    secondaryHex: 0xd4af37,
    trailHex: 0xf7cf6b,
  },
  {
    name: 'platinum-silver',
    primaryHex: 0xf8fafc,
    secondaryHex: 0x94a3b8,
    trailHex: 0xe6c27a,
  },
  {
    name: 'royal-sapphire',
    primaryHex: 0x7dd3fc,
    secondaryHex: 0x3b82f6,
    trailHex: 0xfde68a,
  },
  {
    name: 'ruby-champagne',
    primaryHex: 0xfda4af,
    secondaryHex: 0xf43f5e,
    trailHex: 0xfde047,
  },
  {
    name: 'emerald-gold',
    primaryHex: 0x6ee7b7,
    secondaryHex: 0x10b981,
    trailHex: 0xfef08a,
  },
  {
    name: 'amethyst-silver',
    primaryHex: 0xd8b4fe,
    secondaryHex: 0xa855f7,
    trailHex: 0xe2e8f0,
  },
] as const;

export interface BurstParticleSpec {
  vx: number;
  vy: number;
  vz: number;
  useSecondary: boolean;
  speedScale: number;
  trailEnabled: boolean;
  sparkle: boolean;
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

/**
 * Generates 3D burst velocity vectors for a given firework explosion pattern.
 */
export function generateBurstVectors(
  pattern: FireworkPattern,
  count: number,
  randomFn: () => number = Math.random
): BurstParticleSpec[] {
  const safeCount = Math.max(8, Math.floor(count));
  const specs: BurstParticleSpec[] = [];

  if (pattern === 'ring' || pattern === 'double_ring') {
    const tiltX = (randomFn() - 0.5) * 0.85;
    const tiltZ = (randomFn() - 0.5) * 0.85;
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);

    const outerCount = pattern === 'double_ring' ? Math.floor(safeCount * 0.65) : safeCount;
    const innerCount = safeCount - outerCount;

    for (let i = 0; i < outerCount; i++) {
      const angle = (Math.PI * 2 * i) / outerCount + (randomFn() - 0.5) * 0.08;
      const jitter = 0.92 + randomFn() * 0.16;
      const rx = Math.cos(angle) * jitter;
      const ry = (randomFn() - 0.5) * 0.08;
      const rz = Math.sin(angle) * jitter;

      // Apply 3D ring tilt
      const y1 = ry * cosX - rz * sinX;
      const z1 = ry * sinX + rz * cosX;
      const x2 = rx * cosZ - y1 * sinZ;
      const y2 = rx * sinZ + y1 * cosZ;

      specs.push({
        vx: x2,
        vy: y2,
        vz: z1,
        useSecondary: i % 4 === 0,
        speedScale: 1.05,
        trailEnabled: true,
        sparkle: i % 3 === 0,
      });
    }

    for (let i = 0; i < innerCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(innerCount, 1));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 0.52 + randomFn() * 0.15;
      specs.push({
        vx: Math.sin(phi) * Math.cos(theta) * r,
        vy: Math.cos(phi) * r,
        vz: Math.sin(phi) * Math.sin(theta) * r,
        useSecondary: true,
        speedScale: 0.8,
        trailEnabled: false,
        sparkle: true,
      });
    }
    return specs;
  }

  if (pattern === 'starburst') {
    const rays = 8;
    for (let i = 0; i < safeCount; i++) {
      const rayIndex = i % rays;
      const baseTheta = (Math.PI * 2 * rayIndex) / rays;
      const basePhi = Math.PI * (0.28 + 0.44 * ((rayIndex % 2 === 0 ? 0.35 : 0.65)));
      const spread = 0.16;
      const theta = baseTheta + (randomFn() - 0.5) * spread;
      const phi = basePhi + (randomFn() - 0.5) * spread;
      const radial = 0.45 + ((i / safeCount) * 0.72) + randomFn() * 0.14;

      specs.push({
        vx: Math.sin(phi) * Math.cos(theta) * radial,
        vy: Math.cos(phi) * radial,
        vz: Math.sin(phi) * Math.sin(theta) * radial,
        useSecondary: rayIndex % 2 === 1,
        speedScale: 1.15,
        trailEnabled: i % 2 === 0,
        sparkle: true,
      });
    }
    return specs;
  }

  // Spherical patterns: chrysanthemum, peony, willow (Fibonacci sphere distribution)
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < safeCount; i++) {
    const y = 1 - (i / Math.max(safeCount - 1, 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (randomFn() - 0.5) * 0.22;

    const radialScale =
      pattern === 'willow'
        ? 0.75 + randomFn() * 0.35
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
      useSecondary: i % 5 === 0 || (pattern === 'peony' && randomFn() > 0.68),
      speedScale: pattern === 'willow' ? 0.92 : pattern === 'chrysanthemum' ? 1.1 : 1.0,
      trailEnabled: pattern !== 'peony' || i % 2 === 0,
      sparkle: pattern === 'chrysanthemum' ? i % 3 === 0 : randomFn() > 0.45,
    });
  }

  return specs;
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
 * Choreographed opening volley: staggered launches from varied positions across the entire sky.
 */
export function createOpeningSalvoPlan(): SalvoShellPlan[] {
  return [
    {
      delaySec: 0.0,
      launchX: -14.5,
      targetX: -13.5,
      targetY: 5.8,
      targetZ: -2.2,
      pattern: 'chrysanthemum',
      paletteIndex: 0, // champagne gold
      scale: 1.25,
    },
    {
      delaySec: 0.18,
      launchX: 14.5,
      targetX: 13.8,
      targetY: 6.4,
      targetZ: -2.6,
      pattern: 'double_ring',
      paletteIndex: 2, // royal sapphire & gold
      scale: 1.28,
    },
    {
      delaySec: 0.45,
      launchX: -5.5,
      targetX: -4.2,
      targetY: 8.2,
      targetZ: -1.4,
      pattern: 'willow',
      paletteIndex: 1, // platinum silver & gold
      scale: 1.32,
    },
    {
      delaySec: 0.72,
      launchX: 6.0,
      targetX: 5.4,
      targetY: 4.2,
      targetZ: -1.8,
      pattern: 'starburst',
      paletteIndex: 3, // ruby & champagne
      scale: 1.2,
    },
    {
      delaySec: 1.05,
      launchX: -17.5,
      targetX: -16.2,
      targetY: 2.4,
      targetZ: -3.4,
      pattern: 'peony',
      paletteIndex: 4, // emerald & gold
      scale: 1.18,
    },
    {
      delaySec: 1.32,
      launchX: 17.0,
      targetX: 15.8,
      targetY: 2.8,
      targetZ: -3.0,
      pattern: 'ring',
      paletteIndex: 5, // amethyst & silver
      scale: 1.22,
    },
    {
      delaySec: 1.62,
      launchX: 0,
      targetX: 0.4,
      targetY: 7.0,
      targetZ: -1.0,
      pattern: 'chrysanthemum',
      paletteIndex: 0,
      scale: 1.35,
    },
  ];
}

/**
 * Grand finale salvo: multiple shells exploding together across the entire sky.
 */
export function createFinaleSalvoPlan(baseDelaySec: number = 0): SalvoShellPlan[] {
  return [
    {
      delaySec: baseDelaySec + 0.0,
      launchX: -16.5,
      targetX: -15.6,
      targetY: 5.6,
      targetZ: -2.8,
      pattern: 'willow',
      paletteIndex: 0,
      scale: 1.3,
    },
    {
      delaySec: baseDelaySec + 0.06,
      launchX: 16.5,
      targetX: 15.6,
      targetY: 5.8,
      targetZ: -2.8,
      pattern: 'willow',
      paletteIndex: 1,
      scale: 1.3,
    },
    {
      delaySec: baseDelaySec + 0.12,
      launchX: -8.0,
      targetX: -7.6,
      targetY: 7.8,
      targetZ: -1.8,
      pattern: 'double_ring',
      paletteIndex: 2,
      scale: 1.32,
    },
    {
      delaySec: baseDelaySec + 0.16,
      launchX: 8.0,
      targetX: 7.6,
      targetY: 7.6,
      targetZ: -1.8,
      pattern: 'starburst',
      paletteIndex: 3,
      scale: 1.32,
    },
    {
      delaySec: baseDelaySec + 0.22,
      launchX: 0,
      targetX: 0,
      targetY: 6.8,
      targetZ: -1.0,
      pattern: 'chrysanthemum',
      paletteIndex: 0,
      scale: 1.48,
    },
    {
      delaySec: baseDelaySec + 0.3,
      launchX: -11.5,
      targetX: -10.8,
      targetY: 2.2,
      targetZ: -3.2,
      pattern: 'peony',
      paletteIndex: 4,
      scale: 1.2,
    },
    {
      delaySec: baseDelaySec + 0.34,
      launchX: 11.5,
      targetX: 10.8,
      targetY: 2.4,
      targetZ: -3.2,
      pattern: 'ring',
      paletteIndex: 5,
      scale: 1.2,
    },
  ];
}
