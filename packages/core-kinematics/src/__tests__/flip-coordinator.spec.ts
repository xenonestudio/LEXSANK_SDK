// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FlipTransition, SPRING_PRESETS } from '../index.js';
import type { Rect2D } from '../index.js';

describe('@lexsank/core-kinematics — FlipTransition', () => {
  it('inverts geometry accurately at p = 0 and maintains scale * inverseScale === 1 throughout flight', () => {
    const firstRect: Rect2D = { x: 24, y: 80, width: 120, height: 40, borderRadius: 8 };
    const lastRect: Rect2D = { x: 200, y: 160, width: 480, height: 320, borderRadius: 16 };

    const flip = new FlipTransition(firstRect, lastRect, SPRING_PRESETS.spatial);

    // At p = 0, transformed vertices must match firstRect exactly
    const t0 = flip.getCurrentTransform();
    assert.equal(lastRect.x + t0.translateX, firstRect.x);
    assert.equal(lastRect.y + t0.translateY, firstRect.y);
    assert.ok(Math.abs(lastRect.width * t0.scaleX - firstRect.width) < 1e-12);
    assert.ok(Math.abs(lastRect.height * t0.scaleY - firstRect.height) < 1e-12);
    assert.ok(Math.abs(t0.scaleX * t0.inverseScaleX - 1) < 1e-12);
    assert.ok(Math.abs(t0.scaleY * t0.inverseScaleY - 1) < 1e-12);

    // Step at 120Hz until settled
    let done = false;
    let lastTransform = t0;
    for (let i = 0; i < 300 && !done; i += 1) {
      const res = flip.step(1 / 120);
      lastTransform = res.transform;
      done = res.done;
      assert.ok(Math.abs(lastTransform.scaleX * lastTransform.inverseScaleX - 1) < 1e-12);
      assert.ok(Math.abs(lastTransform.scaleY * lastTransform.inverseScaleY - 1) < 1e-12);
    }

    assert.equal(done, true);
    assert.equal(lastTransform.translateX, 0);
    assert.equal(lastTransform.translateY, 0);
    assert.equal(lastTransform.scaleX, 1);
    assert.equal(lastTransform.scaleY, 1);
    assert.equal(lastTransform.borderRadius, 16);
  });
});
