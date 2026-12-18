/**
 * Pure Three.js 3D Fireworks Choreography, Pointer Throttling & Physics Math Engine
 * Decoupled from DOM/WebGL so patterns, trajectories, throttling, and salvo schedules
 * are deterministic and unit-tested.
 */

export type FireworkPattern =
  | 'chrysanthemum'
  | 'peony'
  | 'willow'
  | 'ring'
  | 'double_ring'
  | 'starburst'
  | 'palm';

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
  {
    name: 'imperial-amber',
    primaryHex: 0xfef08a,
    secondaryHex: 0xf59e0b,
    trailHex: 0xfef3c7,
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

export interface PointerThrottleInput {
  nowMs: number;
  lastTriggerMs: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  minIntervalMs: number;
  minDistancePx: number;
}

export interface CursorTrajectory {
  launchX: number;
  launchY: number;
  launchZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

/**
 * Determines whether a cursor move or finger drag should launch a new firework,
 * balancing fluid visual responsiveness with browser/GPU particle budgets.
 */
export function shouldTriggerPointerFirework(input: PointerThrottleInput): boolean {
  const { nowMs, lastTriggerMs, x, y, lastX, lastY, minIntervalMs, minDistancePx } = input;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

  const elapsed = nowMs - lastTriggerMs;
  if (elapsed < minIntervalMs) {
    return false;
  }

  if (!Number.isFinite(lastX) || !Number.isFinite(lastY)) {
    return true;
  }

  const distance = Math.hypot(x - lastX, y - lastY);
  return distance >= minDistancePx;
}

/**
 * Computes a realistic upward launch origin below the lower horizon and the exact
 * 3D sky burst position matching normalized cursor/tap coordinates (ndcX, ndcY in [-1, 1]).
 */
export function computeCursorLaunchTrajectory(
  ndcX: number,
  ndcY: number,
  halfWidth: number,
  halfHeight: number,
  cameraY: number = 1.5,
  planeZ: number = -2,
  horizontalDrift: number = 0
): CursorTrajectory {
  const clampedNdcX = Math.max(-0.96, Math.min(0.96, ndcX));
  const clampedNdcY = Math.max(-0.92, Math.min(0.94, ndcY));

  const targetX = clampedNdcX * halfWidth;
  const targetY = cameraY + clampedNdcY * halfHeight;
  const horizonBottomY = cameraY - halfHeight - 1.5;

  const launchY = Math.min(horizonBottomY, targetY - 6.5);
  const launchX = targetX + horizontalDrift;

  return {
    launchX,
    launchY,
    launchZ: planeZ - 1.2,
    targetX,
    targetY,
    targetZ: planeZ,
  };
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
      const jitter = 0.94 + randomFn() * 0.16;
      const rx = Math.cos(angle) * jitter;
      const ry = (randomFn() - 0.5) * 0.09;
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
        sparkle: i % 3 === 0,
      });
    }

    for (let i = 0; i < innerCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(innerCount, 1));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 0.52 + randomFn() * 0.16;
      specs.push({
        vx: Math.sin(phi) * Math.cos(theta) * r,
        vy: Math.cos(phi) * r,
        vz: Math.sin(phi) * Math.sin(theta) * r,
        useSecondary: true,
        speedScale: 0.82,
        trailEnabled: false,
        sparkle: true,
      });
    }
    return specs;
  }

  if (pattern === 'starburst') {
    const rays = 10;
    for (let i = 0; i < safeCount; i++) {
      const rayIndex = i % rays;
      const baseTheta = (Math.PI * 2 * rayIndex) / rays;
      const basePhi = Math.PI * (0.26 + 0.48 * (rayIndex % 2 === 0 ? 0.32 : 0.68));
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
        trailEnabled: i % 2 === 0,
        sparkle: true,
      });
    }
    return specs;
  }

  if (pattern === 'palm') {
    const fronds = 8;
    for (let i = 0; i < safeCount; i++) {
      const frondIdx = i % fronds;
      const baseTheta = (Math.PI * 2 * frondIdx) / fronds + (randomFn() - 0.5) * 0.18;
      const upBias = 0.42 + (i / safeCount) * 0.62;
      const arcAngle = Math.acos(Math.max(-0.3, Math.min(0.98, upBias)));
      const radial = 0.88 + randomFn() * 0.32;
      const spread = (randomFn() - 0.5) * 0.14;

      specs.push({
        vx: Math.sin(arcAngle) * Math.cos(baseTheta + spread) * radial,
        vy: Math.cos(arcAngle) * radial,
        vz: Math.sin(arcAngle) * Math.sin(baseTheta + spread) * radial,
        useSecondary: i % 5 === 0,
        speedScale: 1.24,
        trailEnabled: true,
        sparkle: i % 2 === 0,
      });
    }
    return specs;
  }

  // Spherical patterns: chrysanthemum, peony, willow
  for (let i = 0; i < safeCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / safeCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i + (randomFn() - 0.5) * 0.18;

    let radial = 1.0;
    if (pattern === 'peony') {
      radial = 0.72 + randomFn() * 0.46;
    } else if (pattern === 'willow') {
      radial = 0.84 + randomFn() * 0.32;
    } else {
      radial = 0.94 + randomFn() * 0.22;
    }

    specs.push({
      vx: Math.sin(phi) * Math.cos(theta) * radial,
      vy: Math.cos(phi) * radial,
      vz: Math.sin(phi) * Math.sin(theta) * radial,
      useSecondary: i % 3 === 0,
      speedScale: pattern === 'willow' ? 0.96 : 1.08,
      trailEnabled: pattern !== 'peony' || i % 2 === 0,
      sparkle: pattern !== 'willow' ? i % 3 === 0 : i % 2 === 0,
    });
  }

  return specs;
}

/**
 * Maps normalized viewport coordinates [-1, 1] onto a bounded 3D sky plane.
 */
export function screenNormalizedToWorldTarget(
  ndcX: number,
  ndcY: number
): { x: number; y: number; z: number } {
  const clampedX = Math.max(-1, Math.min(1, ndcX));
  const clampedY = Math.max(-1, Math.min(1, ndcY));
  return {
    x: clampedX * 21,
    y: 1.5 + clampedY * 11,
    z: -1.5,
  };
}

/**
 * Choreographed multi-position opening salvo across the full screen.
 */
export function createOpeningSalvoPlan(): SalvoShellPlan[] {
  return [
    {
      delaySec: 0.05,
      launchX: -12.5,
      targetX: -11.5,
      targetY: 5.2,
      targetZ: -2.0,
      pattern: 'chrysanthemum',
      paletteIndex: 0,
      scale: 1.32,
    },
    {
      delaySec: 0.24,
      launchX: 12.5,
      targetX: 11.5,
      targetY: 5.6,
      targetZ: -2.2,
      pattern: 'double_ring',
      paletteIndex: 1,
      scale: 1.36,
    },
    {
      delaySec: 0.48,
      launchX: -2.0,
      targetX: -0.6,
      targetY: 7.4,
      targetZ: -1.2,
      pattern: 'palm',
      paletteIndex: 2,
      scale: 1.46,
    },
    {
      delaySec: 0.72,
      launchX: 6.2,
      targetX: 5.8,
      targetY: 3.6,
      targetZ: -2.8,
      pattern: 'starburst',
      paletteIndex: 3,
      scale: 1.3,
    },
    {
      delaySec: 0.96,
      launchX: -16.8,
      targetX: -15.4,
      targetY: 3.0,
      targetZ: -3.2,
      pattern: 'willow',
      paletteIndex: 4,
      scale: 1.34,
    },
    {
      delaySec: 1.2,
      launchX: 17.0,
      targetX: 15.8,
      targetY: 3.2,
      targetZ: -3.0,
      pattern: 'ring',
      paletteIndex: 5,
      scale: 1.32,
    },
    {
      delaySec: 1.44,
      launchX: 0,
      targetX: 0.4,
      targetY: 7.4,
      targetZ: -1.0,
      pattern: 'chrysanthemum',
      paletteIndex: 6,
      scale: 1.48,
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
      scale: 1.4,
    },
    {
      delaySec: baseDelaySec + 0.05,
      launchX: 16.5,
      targetX: 15.6,
      targetY: 5.8,
      targetZ: -2.8,
      pattern: 'willow',
      paletteIndex: 1,
      scale: 1.4,
    },
    {
      delaySec: baseDelaySec + 0.1,
      launchX: -8.0,
      targetX: -7.6,
      targetY: 7.8,
      targetZ: -1.8,
      pattern: 'double_ring',
      paletteIndex: 2,
      scale: 1.42,
    },
    {
      delaySec: baseDelaySec + 0.14,
      launchX: 8.0,
      targetX: 7.6,
      targetY: 7.6,
      targetZ: -1.8,
      pattern: 'starburst',
      paletteIndex: 3,
      scale: 1.42,
    },
    {
      delaySec: baseDelaySec + 0.2,
      launchX: 0,
      targetX: 0,
      targetY: 6.8,
      targetZ: -1.0,
      pattern: 'chrysanthemum',
      paletteIndex: 0,
      scale: 1.56,
    },
    {
      delaySec: baseDelaySec + 0.26,
      launchX: -11.5,
      targetX: -10.8,
      targetY: 2.2,
      targetZ: -3.2,
      pattern: 'palm',
      paletteIndex: 4,
      scale: 1.32,
    },
    {
      delaySec: baseDelaySec + 0.3,
      launchX: 11.5,
      targetX: 10.8,
      targetY: 2.4,
      targetZ: -3.2,
      pattern: 'ring',
      paletteIndex: 5,
      scale: 1.32,
    },
    {
      delaySec: baseDelaySec + 0.36,
      launchX: 0,
      targetX: -0.2,
      targetY: 9.2,
      targetZ: -1.4,
      pattern: 'starburst',
      paletteIndex: 6,
      scale: 1.48,
    },
  ];
}
