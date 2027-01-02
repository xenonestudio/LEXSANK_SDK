// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { SCALE, type PhysicalProfile } from "./types.js";

export const WATER_DENSITY_FP = 10_000 as const; // 1.0000 g/cm^3 scaled

/**
 * Returns density in fixed-point (grams / cm^3 * SCALE).
 */
export function computeDensityFp(profile: PhysicalProfile): number {
  const safeVolume = Math.max(1, Math.trunc(profile.volumeCm3));
  return Math.trunc((Math.max(0, Math.trunc(profile.massGrams)) * SCALE) / safeVolume);
}

/**
 * Returns true if the item floats in water (density < water density or positive buoyancy offset).
 */
export function doesItemFloat(profile: PhysicalProfile, fluidDensityFp = WATER_DENSITY_FP): boolean {
  const densityFp = computeDensityFp(profile);
  return densityFp - Math.trunc(profile.buoyancyFp) < Math.trunc(fluidDensityFp);
}

/**
 * Returns net static friction in fixed-point against a surface friction multiplier.
 */
export function computeStaticFrictionFp(profile: PhysicalProfile, surfaceFrictionFp: number): number {
  return Math.trunc((Math.max(0, Math.trunc(profile.frictionFp)) * Math.max(0, Math.trunc(surfaceFrictionFp))) / SCALE);
}

/**
 * Returns combined stack mass in grams (integer safe).
 */
export function computeStackMassGrams(profile: PhysicalProfile, quantity: number): number {
  return Math.max(0, Math.trunc(profile.massGrams)) * Math.max(0, Math.trunc(quantity));
}
