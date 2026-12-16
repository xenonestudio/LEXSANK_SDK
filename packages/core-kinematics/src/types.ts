// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type SpringPresetName = 'snappy' | 'fluid' | 'spatial' | 'elastic' | 'instant';

export interface SpringConfig {
  /** Spring stiffness constant (N/m). Typical range: 180 - 600 */
  readonly stiffness: number;
  /** Damping coefficient (N*s/m). Controls oscillation decay */
  readonly damping: number;
  /** Virtual mass (kg). Default: 1 */
  readonly mass: number;
  /** Displacement threshold to declare mechanical rest */
  readonly restDelta: number;
  /** Velocity threshold to declare mechanical rest */
  readonly restSpeed: number;
}

export interface KinematicParticle {
  position: number;
  velocity: number;
  target: number;
  readonly config: SpringConfig;
  isAtRest: boolean;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly borderRadius?: number;
}

export interface FlipTransform {
  readonly translateX: number;
  readonly translateY: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Inverse factors (1 / scale) to prevent distortion on child content */
  readonly inverseScaleX: number;
  readonly inverseScaleY: number;
  readonly borderRadius: number;
}

export interface Vector2D {
  readonly x: number;
  readonly y: number;
}

export interface Vector3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface OpticalSurfaceOutput {
  /** Specular border highlight intensity (0.0 to 1.0) */
  readonly specularIntensity: number;
  /** Light incidence angle in radians for directional gradients */
  readonly lightAngleRad: number;
  /** Ambient occlusion blur radius in px/dp */
  readonly occlusionBlurRadius: number;
  /** Vertical projected occlusion offset in px/dp */
  readonly occlusionOffsetY: number;
  /** Ambient occlusion shadow opacity */
  readonly occlusionAlpha: number;
}
