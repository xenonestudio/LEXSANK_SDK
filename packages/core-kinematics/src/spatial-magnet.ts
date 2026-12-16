// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export interface MagnetInput {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly targetCenterX: number;
  readonly targetCenterY: number;
  /** Maximum attraction radius in px/dp */
  readonly radius: number;
  /** Maximum pull strength factor (0.0 to 1.0) */
  readonly strength: number;
}

export interface MagnetOffset {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly isActive: boolean;
}

const INACTIVE_OFFSET: MagnetOffset = Object.freeze({
  offsetX: 0,
  offsetY: 0,
  isActive: false,
});

/**
 * Pure zero-allocation-when-inactive magnetic pull calculator for 120Hz pointer interactions.
 */
export function computeMagneticPull(input: MagnetInput): MagnetOffset {
  const dx = input.pointerX - input.targetCenterX;
  const dy = input.pointerY - input.targetCenterY;
  const distSq = dx * dx + dy * dy;
  const radiusSq = input.radius * input.radius;

  if (distSq >= radiusSq || input.radius <= 0) {
    return INACTIVE_OFFSET;
  }

  const dist = Math.sqrt(distSq);
  const falloff = Math.pow(1 - dist / input.radius, 2) * input.strength;

  return {
    offsetX: dx * falloff,
    offsetY: dy * falloff,
    isActive: true,
  };
}
