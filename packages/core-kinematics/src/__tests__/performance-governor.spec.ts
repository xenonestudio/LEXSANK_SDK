// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PerformanceGovernor } from '../index.js';

describe('@lexsank/core-kinematics — PerformanceGovernor', () => {
  it('downgrades high -> balanced -> low on P95 spikes and enforces cooldown hysteresis', () => {
    const gov = new PerformanceGovernor({
      windowSize: 20,
      cooldownMs: 2000,
      balancedThresholdMs: 9.5,
      lowThresholdMs: 15.0,
    });

    // 20 frames at 11ms -> triggers downgrade to 'balanced' at t = 1000ms
    for (let i = 0; i < 20; i += 1) {
      gov.recordFrame(11.0, 1000);
    }
    assert.equal(gov.getProfile(), 'balanced');

    // Immediate spike to 20ms during cooldown (t = 1500ms) -> must NOT flap
    for (let i = 0; i < 20; i += 1) {
      gov.recordFrame(20.0, 1500);
    }
    assert.equal(gov.getProfile(), 'balanced');

    // After cooldown expires (t = 3500ms) -> downgrades cleanly to 'low'
    gov.recordFrame(20.0, 3500);
    assert.equal(gov.getProfile(), 'low');

    // Recovery after cooldown when frames return to healthy 4ms (< 78% of 9.5ms)
    for (let i = 0; i < 20; i += 1) {
      gov.recordFrame(4.0, 6000);
    }
    assert.equal(gov.getProfile(), 'high');
  });
});
