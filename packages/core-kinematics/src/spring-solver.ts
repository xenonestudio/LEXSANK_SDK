// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { KinematicParticle, SpringConfig, SpringPresetName } from './types.js';

export const SPRING_PRESETS: Readonly<Record<SpringPresetName, SpringConfig>> = {
  snappy: { stiffness: 500, damping: 35, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  fluid: { stiffness: 320, damping: 32, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  spatial: { stiffness: 260, damping: 32.25, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  elastic: { stiffness: 420, damping: 22, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  instant: { stiffness: Infinity, damping: Infinity, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
};

export function createSpringParticle(
  initialPosition: number,
  target: number,
  config: SpringConfig = SPRING_PRESETS.snappy,
  initialVelocity = 0
): KinematicParticle {
  return {
    position: initialPosition,
    velocity: initialVelocity,
    target,
    config,
    isAtRest: initialPosition === target && initialVelocity === 0,
  };
}

/**
 * Closed-form analytical solver for m*x'' + c*x' + k*(x - target) = 0.
 * Frame-rate invariant across 60Hz, 120Hz, 144Hz, and background tab stalls.
 */
export function stepSpringParticle(particle: KinematicParticle, dtSeconds: number): void {
  const { stiffness: k, damping: c, mass: m, restDelta, restSpeed } = particle.config;

  // Immediate settle for prefers-reduced-motion, instant preset, or non-positive stiffness/mass
  if (!Number.isFinite(k) || k <= 0 || m <= 0 || dtSeconds <= 0) {
    particle.position = particle.target;
    particle.velocity = 0;
    particle.isAtRest = true;
    return;
  }

  // Cap dt at 64ms (~15 FPS) to avoid harsh jumps after tab suspension
  const dt = Math.min(dtSeconds, 0.064);

  const x0 = particle.position - particle.target;
  const v0 = particle.velocity;

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  let nextOffset: number;
  let nextVelocity: number;

  if (zeta < 1) {
    // Underdamped oscillator
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * dt);
    const cosTerm = Math.cos(omegaD * dt);
    const sinTerm = Math.sin(omegaD * dt);
    const coeffB = (zeta * omega0 * x0 + v0) / omegaD;

    nextOffset = envelope * (x0 * cosTerm + coeffB * sinTerm);
    nextVelocity =
      envelope *
      ((coeffB * omegaD - x0 * zeta * omega0) * cosTerm -
        (x0 * omegaD + coeffB * zeta * omega0) * sinTerm);
  } else if (Math.abs(zeta - 1) < 1e-6) {
    // Critically damped oscillator (fastest non-oscillating settle)
    const envelope = Math.exp(-omega0 * dt);
    const coeffB = v0 + omega0 * x0;

    nextOffset = envelope * (x0 + coeffB * dt);
    nextVelocity = envelope * (v0 - omega0 * coeffB * dt);
  } else {
    // Overdamped oscillator
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega0 * (zeta - s);
    const r2 = -omega0 * (zeta + s);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;

    const exp1 = Math.exp(r1 * dt);
    const exp2 = Math.exp(r2 * dt);

    nextOffset = c1 * exp1 + c2 * exp2;
    nextVelocity = c1 * r1 * exp1 + c2 * r2 * exp2;
  }

  particle.position = particle.target + nextOffset;
  particle.velocity = nextVelocity;

  if (Math.abs(nextOffset) <= restDelta && Math.abs(nextVelocity) <= restSpeed) {
    particle.position = particle.target;
    particle.velocity = 0;
    particle.isAtRest = true;
  } else {
    particle.isAtRest = false;
  }
}

export class SdkInvariantError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(`[${code}] ${message}`);
    this.name = 'SdkInvariantError';
    this.code = code;
  }
}

export interface ClampedSpringInput {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass?: number;
}

/**
 * Fail-fast invariant check in devMode; safe clamping in production.
 */
export function sanitizeSpringParameters(
  input: ClampedSpringInput,
  devMode = false
): Required<ClampedSpringInput> {
  const mass = input.mass ?? 1;
  if (devMode && (input.stiffness < 0 || input.damping < 0 || mass <= 0)) {
    throw new SdkInvariantError(
      'SDK_KIN_001',
      `Parámetros físicos inválidos: stiffness=${input.stiffness}, damping=${input.damping}, mass=${mass}`
    );
  }

  return {
    stiffness: Number.isFinite(input.stiffness) ? Math.max(0, input.stiffness) : 500,
    damping: Number.isFinite(input.damping) ? Math.max(0, input.damping) : 35,
    mass: Number.isFinite(mass) ? Math.max(0.01, mass) : 1,
  };
}

/**
 * Retargets an active particle in-flight while preserving position x(t) and velocity v(t).
 */
export function retargetParticle(particle: KinematicParticle, nextTarget: number): void {
  particle.target = nextTarget;
  particle.isAtRest = false;
}
