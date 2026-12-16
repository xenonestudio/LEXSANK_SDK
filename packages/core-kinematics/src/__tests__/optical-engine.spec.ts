// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeOpticalSurface } from '../index.js';
import type { Rect2D } from '../index.js';

describe('@lexsank/core-kinematics — Optical Engine', () => {
  const card: Rect2D = { x: 100, y: 100, width: 200, height: 100 };

  it('defaults to zenith-frontal light angle when pointer is absent', () => {
    const out = computeOpticalSurface(card, 8, null);
    assert.ok(Math.abs(out.lightAngleRad - -Math.PI / 2) < 1e-12);
    assert.equal(out.occlusionBlurRadius, 12);
    assert.equal(out.occlusionOffsetY, 4);
  });

  it('applies Gaussian specular falloff centered on pointer distance', () => {
    const center = computeOpticalSurface(card, 8, { x: 200, y: 150 });
    const near = computeOpticalSurface(card, 8, { x: 300, y: 150 });
    const far = computeOpticalSurface(card, 8, { x: 900, y: 900 });

    assert.ok(center.specularIntensity > near.specularIntensity);
    assert.ok(near.specularIntensity > far.specularIntensity);
    assert.ok(center.specularIntensity <= 1);
    // Pointer to the right of center => angle === 0
    assert.ok(Math.abs(near.lightAngleRad - 0) < 1e-12);
  });

  it('scales ambient occlusion monotonically with Z and clamps sunken negative elevation', () => {
    const sunken = computeOpticalSurface(card, -2, null);
    const raised = computeOpticalSurface(card, 2, null);
    const overlay = computeOpticalSurface(card, 16, null);

    assert.equal(sunken.occlusionBlurRadius, 0);
    assert.equal(sunken.occlusionOffsetY, 0);
    assert.ok(overlay.occlusionBlurRadius > raised.occlusionBlurRadius);
    assert.ok(overlay.occlusionAlpha > raised.occlusionAlpha);
    assert.ok(overlay.occlusionAlpha <= 0.35);
  });
});
