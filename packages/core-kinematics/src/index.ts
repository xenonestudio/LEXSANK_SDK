// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type {
  FlipTransform,
  KinematicParticle,
  OpticalSurfaceOutput,
  Rect2D,
  SpringConfig,
  SpringPresetName,
  Vector2D,
  Vector3D,
} from './types.js';

export type { ClampedSpringInput } from './spring-solver.js';
export {
  SPRING_PRESETS,
  SdkInvariantError,
  createSpringParticle,
  retargetParticle,
  sanitizeSpringParameters,
  stepSpringParticle,
} from './spring-solver.js';

export type { FrameCallback, FrameCanceler, FrameRequester } from './kinematic-scheduler.js';
export { KinematicScheduler } from './kinematic-scheduler.js';

export { FlipTransition } from './flip-coordinator.js';

export { GLOBAL_LIGHT_SOURCE, computeOpticalSurface } from './optical-engine.js';

export type { MagnetInput, MagnetOffset } from './spatial-magnet.js';
export { computeMagneticPull } from './spatial-magnet.js';

export type {
  PerformanceGovernorOptions,
  PerformanceProfile,
} from './performance-governor.js';
export { PerformanceGovernor } from './performance-governor.js';
