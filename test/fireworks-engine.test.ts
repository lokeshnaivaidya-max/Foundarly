import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIREWORK_PALETTES,
  FireworkPattern,
  generateBurstVectors,
  screenNormalizedToWorldTarget,
  createOpeningSalvoPlan,
  createFinaleSalvoPlan,
} from '../src/utils/fireworksEngine.js';

describe('New Year 2027 3D Fireworks Engine', () => {
  it('generates valid 3D burst vectors for all six explosion patterns', () => {
    const patterns: FireworkPattern[] = [
      'chrysanthemum',
      'peony',
      'willow',
      'ring',
      'double_ring',
      'starburst',
    ];

    // Deterministic seeded PRNG for reproducible tests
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
        assert.ok(mag > 0.1 && mag < 2.0, `Pattern ${pattern} magnitude ${mag} out of range`);
        maxZ = Math.max(maxZ, v.vz);
        minZ = Math.min(minZ, v.vz);
        if (v.useSecondary) secondaryCount += 1;
      }

      assert.ok(maxZ - minZ > 0.1, `Pattern ${pattern} must occupy 3D depth`);
      assert.ok(secondaryCount > 0, `Pattern ${pattern} must include secondary color accents`);
    }
  });

  it('provides luxury champagne-gold, silver, and multi-hue palettes', () => {
    assert.ok(FIREWORK_PALETTES.length >= 6);
    assert.equal(FIREWORK_PALETTES[0].name, 'champagne-gold');
    assert.equal(FIREWORK_PALETTES[1].name, 'platinum-silver');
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

  it('choreographs staggered opening salvo and multi-shell finale across the sky', () => {
    const opening = createOpeningSalvoPlan();
    assert.ok(opening.length >= 5);
    for (let i = 1; i < opening.length; i++) {
      assert.ok(opening[i].delaySec > opening[i - 1].delaySec);
    }

    const finale = createFinaleSalvoPlan(2.2);
    assert.ok(finale.length >= 6);
    // Finale spans both left and right sides plus central hero shell
    const hasLeft = finale.some((s) => s.targetX < -8);
    const hasRight = finale.some((s) => s.targetX > 8);
    const hasCenter = finale.some((s) => Math.abs(s.targetX) < 1);
    assert.ok(hasLeft && hasRight && hasCenter);
  });
});
