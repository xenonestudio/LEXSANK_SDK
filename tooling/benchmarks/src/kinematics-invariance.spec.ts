// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SPRING_PRESETS,
  createSpringParticle,
  retargetParticle,
  stepSpringParticle,
} from '@lexsank/core-kinematics';
import {
  FRAME_BUDGET_MS_P95,
  computePercentile,
  extractAnimationFrameDurations,
} from './web-frame-budget.js';

describe('Kinematics Invariance & 120Hz Frame Budget Gate', () => {
  it('verifies 60Hz vs 120Hz analytical invariance (< 1e-12) and C1 interruption continuity', () => {
    const p60 = createSpringParticle(0, 240, SPRING_PRESETS.spatial);
    const p120 = createSpringParticle(0, 240, SPRING_PRESETS.spatial);

    for (let i = 0; i < 60; i += 1) stepSpringParticle(p60, 1 / 60);
    for (let i = 0; i < 120; i += 1) stepSpringParticle(p120, 1 / 120);

    assert.ok(Math.abs(p60.position - p120.position) < 1e-12);

    const pInterrupt = createSpringParticle(0, 300, SPRING_PRESETS.snappy);
    for (let i = 0; i < 10; i += 1) stepSpringParticle(pInterrupt, 1 / 120);
    const vBefore = pInterrupt.velocity;
    retargetParticle(pInterrupt, 0);
    stepSpringParticle(pInterrupt, 0.001);
    assert.equal(Math.sign(pInterrupt.velocity), Math.sign(vBefore));
  });

  it('steps 1,000 concurrent spring particles within the 2.5ms P95 120Hz frame budget', () => {
    const particles = Array.from({ length: 1_000 }, (_, i) =>
      createSpringParticle(0, 100 + (i % 50), SPRING_PRESETS.snappy)
    );

    const frameDurationsMs: number[] = [];
    for (let frame = 0; frame < 120; frame += 1) {
      const start = performance.now();
      for (const p of particles) {
        stepSpringParticle(p, 1 / 120);
      }
      frameDurationsMs.push(performance.now() - start);
    }

    const p95 = computePercentile(frameDurationsMs, 95);
    assert.ok(p95 <= FRAME_BUDGET_MS_P95, `P95 frame time ${p95.toFixed(3)}ms exceeded ${FRAME_BUDGET_MS_P95}ms`);
  });

  it('parses CDP FireAnimationFrame traces and evaluates P95 budget accurately', () => {
    const mockTrace = [
      JSON.stringify([
        { name: 'FireAnimationFrame', dur: 800 },
        { name: 'Paint', dur: 500 },
        { name: 'FireAnimationFrame', dur: 1200 },
      ]),
      JSON.stringify([{ name: 'FireAnimationFrame', dur: 1900 }]),
    ].join('\n');

    const durations = extractAnimationFrameDurations(mockTrace);
    assert.deepEqual(durations, [0.8, 1.2, 1.9]);
    assert.ok(computePercentile(durations, 95) <= FRAME_BUDGET_MS_P95);
  });
});
