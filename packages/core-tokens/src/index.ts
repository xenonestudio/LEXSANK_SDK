// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type {
  CieLabColor,
  ColorMode,
  CompiledColorEntry,
  CompiledSpatialSurface,
  CompiledSpringToken,
  DimensionValue,
  DirectionalLightVector,
  ElevationLevel,
  FluidTypographyValue,
  InteractiveColorStates,
  OklabColor,
  OklchColor,
  SpatialSurfaceValue,
  SpecularMode,
  SpringSpecValue,
  TokenAST,
  ValidationIssue,
  ValidationResult,
} from './types.js';

export {
  clamp,
  computeDampingRatio,
  deltaE2000,
  deriveInteractiveStates,
  formatOklchCss,
  oklabToCieLab,
  oklabToOklch,
  oklchToOklab,
  round,
} from './color-math.js';

export { validateTokenDocument } from './validator.js';
export { buildTokenAST, loadResolverConfig } from './compiler/build-ast.js';
export { emitWebCss } from './compiler/emit-css.js';
export { emitAndroidKotlin } from './compiler/emit-kotlin.js';
