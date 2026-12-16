// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeMagneticPull } from '../index.js';

describe('@lexsank/core-kinematics — Spatial Magnet', () => {
  it('returns frozen zero-allocation inactive singleton when outside radius', () => {
    const a = computeMagneticPull({
      pointerX: 400,
      pointerY: 400,
      targetCenterX: 100,
      targetCenterY: 100,
      radius: 120,
      strength: 0.4,
    });
    const b = computeMagneticPull({
      pointerX: 500,
      pointerY: 500,
      targetCenterX: 100,
      targetCenterY: 100,
      radius: 120,
      strength: 0.4,
    });

    assert.equal(a.isActive, false);
    assert.equal(a.offsetX, 0);
    assert.equal(a.offsetY, 0);
    assert.strictEqual(a, b);
    assert.equal(Object.isFrozen(a), true);
  });

  it('applies smooth inverse-quadratic pull inside attraction radius', () => {
    const near = computeMagneticPull({
      pointerX: 130,
      pointerY: 100,
      targetCenterX: 100,
      targetCenterY: 100,
      radius: 100,
      strength: 0.5,
    });
    const far = computeMagneticPull({
      pointerX: 190,
      pointerY: 100,
      targetCenterX: 100,
      targetCenterY: 100,
      radius: 100,
      strength: 0.5,
    });

    assert.equal(near.isActive, true);
    assert.equal(near.offsetY, 0);
    assert.ok(near.offsetX > far.offsetX && far.offsetX > 0);
  });
});
