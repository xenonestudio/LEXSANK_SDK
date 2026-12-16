// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { OpticalSurfaceOutput, Rect2D, Vector2D, Vector3D } from './types.js';

/** Global zenith-frontal ambient light source */
export const GLOBAL_LIGHT_SOURCE: Vector3D = { x: 0, y: -1, z: 1.5 };

export function computeOpticalSurface(
  surfaceRect: Rect2D,
  elevationZ: number,
  pointerGlobal: Vector2D | null,
  sigmaRadius = 220,
  isRtl = false
): OpticalSurfaceOutput {
  const centerX = surfaceRect.x + surfaceRect.width * 0.5;
  const centerY = surfaceRect.y + surfaceRect.height * 0.5;

  let specularIntensity = 0.08 + Math.min(elevationZ * 0.004, 0.14);
  let lightAngleRad = Math.atan2(GLOBAL_LIGHT_SOURCE.y, GLOBAL_LIGHT_SOURCE.x);

  if (pointerGlobal !== null) {
    const rawDx = pointerGlobal.x - centerX;
    const dx = isRtl ? -rawDx : rawDx;
    const dy = pointerGlobal.y - centerY;
    const distanceSq = dx * dx + dy * dy;

    // Gaussian falloff: I(d) = exp(-d^2 / (2 * sigma^2))
    const safeSigma = sigmaRadius > 0 ? sigmaRadius : 220;
    const gaussianFalloff = Math.exp(-distanceSq / (2 * safeSigma * safeSigma));
    specularIntensity = Math.min(1, specularIntensity + gaussianFalloff * 0.35);
    lightAngleRad = Math.atan2(dy, dx);
  }

  const clampedZ = Math.max(0, elevationZ);
  const occlusionBlurRadius = clampedZ * 1.5;
  const occlusionOffsetY = clampedZ * 0.5;
  const occlusionAlpha = Math.min(0.35, 0.04 + clampedZ * 0.011);

  return {
    specularIntensity,
    lightAngleRad,
    occlusionBlurRadius,
    occlusionOffsetY,
    occlusionAlpha,
  };
}
