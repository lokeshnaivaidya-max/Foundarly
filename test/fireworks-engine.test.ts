import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CELEBRATION_PHASE_TIMINGS,
  CORE_FIREWORK_PATTERNS,
  FIREWORK_PALETTES,
  FireworkPattern,
  computeTrailTail,
  createFinaleSalvoPlan,
  createInteractionThrottler,
  createOpeningSalvoPlan,
  generateBurstVectors,
  screenNormalizedToWorldTarget,
} from '../src/utils/fireworksEngine.js';

describe('New Year 2027 3D Fireworks Engine', () => {
  it('keeps the greeting visible for 3–5 seconds and the entire opening under 5 seconds', () => {
    const t = CELEBRATION_PHASE_TIMINGS;
    assert.ok(t.greetingDurationMs >= 3000 && t.greetingDurationMs <= 5000);
    assert.ok(t.fireworksToGreetingMs + t.greetingDurationMs + t.exitBurstMs <= 5000);
    assert.ok(t.reducedGreetingMs >= 3000 && t.reducedGreetingMs <= 5000);
    assert.ok(t.reducedFireworksMs + t.reducedGreetingMs + t.reducedExitMs <= 5000);
  });
  it('generates valid 3D burst vectors for all nine explosion patterns', () => {
    const patterns: FireworkPattern[] = [
      'chrysanthemum',
      'peony',
      'willow',
      'ring',
      'double_ring',
      'starburst',
      'palm',
      'brocade',
      'heart',
    ];
    assert.deepEqual(CORE_FIREWORK_PATTERNS, patterns);

    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (const pattern of patterns) {
      const vectors = generateBurstVectors(pattern, 72, nextRand);
      assert.equal(vectors.length, 72, `Pattern ${pattern} must honor requested particle count`);

      let maxZ = -Infinity;
      let minZ = Infinity;
      let secondaryCount = 0;

      for (const v of vectors) {
        assert.ok(Number.isFinite(v.vx) && Number.isFinite(v.vy) && Number.isFinite(v.vz));
        const mag = Math.hypot(v.vx, v.vy, v.vz);
        assert.ok(mag > 0.1 && mag < 2.2, `Pattern ${pattern} magnitude ${mag} out of range`);
        maxZ = Math.max(maxZ, v.vz);
        minZ = Math.min(minZ, v.vz);
        if (v.useSecondary) secondaryCount += 1;
      }

      assert.ok(maxZ - minZ > 0.1, `Pattern ${pattern} must occupy 3D depth`);
      assert.ok(secondaryCount > 0, `Pattern ${pattern} must include secondary color accents`);
    }
  });

  it('throttles continuous mousemove and touch drag events sensibly while allowing immediate clicks', () => {
    const throttler = createInteractionThrottler({
      minIntervalMs: 120,
      minDistancePx: 30,
    });

    assert.equal(throttler.shouldTriggerMove(100, 100, 1000), true, 'First move launches immediately');
    assert.equal(throttler.shouldTriggerMove(150, 150, 1050), false, 'Rapid move inside interval is throttled');
    assert.equal(throttler.shouldTriggerMove(105, 102, 1140), false, 'Tiny jitter under min distance is throttled');
    assert.equal(throttler.shouldTriggerMove(160, 120, 1140), true, 'Move past interval & distance launches');

    // Explicit click resets cooldown window
    throttler.recordExplicitBurst(300, 300, 1200);
    assert.equal(throttler.shouldTriggerMove(360, 360, 1260), false, 'Move right after click respects cooldown');
    assert.equal(throttler.shouldTriggerMove(360, 360, 1340), true, 'Move resumes after cooldown');
  });

  it('computes velocity-aligned comet streak trail segments accurately', () => {
    const tail = computeTrailTail(10, 20, -2, 4, -6, 2, 0.1);
    assert.equal(tail.tx, 9.6);
    assert.equal(tail.ty, 20.6);
    assert.equal(tail.tz, -2.2);
  });

  it('provides midnight champagne gold and silver fireworks', () => {
    assert.ok(FIREWORK_PALETTES.length >= 6);
    assert.equal(FIREWORK_PALETTES[0].name, 'champagne-gold');
    assert.equal(FIREWORK_PALETTES[1].name, 'platinum-silver');
    assert.ok(FIREWORK_PALETTES.some(p => p.name === 'brushed-silver'));
    assert.ok(FIREWORK_PALETTES.some(p => p.name === 'warm-gold'));
    assert.equal(new Set(FIREWORK_PALETTES.map(p=>p.primaryHex)).size, FIREWORK_PALETTES.length);
  });

  it('maps normalized screen click/tap coordinates to bounded 3D sky targets', () => {
    const center = screenNormalizedToWorldTarget(0, 0);
    assert.equal(center.x, 0);
    assert.equal(center.y, 1.5);

    const topRight = screenNormalizedToWorldTarget(1.5, 1.5);
    assert.ok(topRight.x > 18 && topRight.x <= 22);
    assert.ok(topRight.y > 10 && topRight.y <= 13.5);

    const bottomLeft = screenNormalizedToWorldTarget(-1.5, -1.5);
    assert.ok(bottomLeft.x < -18 && bottomLeft.x >= -22);
    assert.ok(bottomLeft.y < -5 && bottomLeft.y >= -8);
  });

  it('choreographs staggered multi-wave opening salvo and grand finale across the sky', () => {
    const opening = createOpeningSalvoPlan();
    assert.ok(opening.length >= 16, 'Opening display should deliver multiple full waves');
    for (let i = 1; i < opening.length; i++) {
      assert.ok(opening[i].delaySec > opening[i - 1].delaySec);
    }
    assert.ok(opening.some((s) => s.targetX < -12));
    assert.ok(opening.some((s) => s.targetX > 12));
    assert.ok(opening.some((s) => Math.abs(s.targetX) < 1));

    const finale = createFinaleSalvoPlan(2.2);
    assert.ok(finale.length >= 12, 'Grand finale should fire a monumental multi-tier salvo');
    const hasLeft = finale.some((s) => s.targetX < -8);
    const hasRight = finale.some((s) => s.targetX > 8);
    const hasCenter = finale.some((s) => Math.abs(s.targetX) < 1);
    assert.ok(hasLeft && hasRight && hasCenter);
  });
});
