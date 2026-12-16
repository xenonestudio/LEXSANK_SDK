// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type ColorMode = 'dark' | 'light';

export type ElevationLevel = 'canvas' | 'sunken' | 'raised' | 'floating' | 'overlay' | 'top';

export type SpecularMode =
  | 'none'
  | 'bottom-inset'
  | 'top-inset'
  | 'perimeter-gradient'
  | 'full-border'
  | 'dynamic-pointer';

export interface OklchColor {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly alpha?: number;
}

export interface OklabColor {
  readonly l: number;
  readonly a: number;
  readonly b: number;
  readonly alpha: number;
}

export interface CieLabColor {
  readonly L: number;
  readonly a: number;
  readonly b: number;
}

export interface InteractiveColorStates {
  readonly idle: OklchColor;
  readonly hover: OklchColor;
  readonly pressed: OklchColor;
  readonly focusRing: OklchColor;
  readonly disabled: OklchColor;
}

export interface SpringSpecValue {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: number;
}

export interface CompiledSpringToken extends SpringSpecValue {
  readonly name: string;
  readonly dampingRatio: number;
  readonly description?: string;
}

export interface DimensionValue {
  readonly value: number;
  readonly unit: 'px' | 'rem' | 'dp';
}

export interface FluidTypographyValue {
  readonly minRem: number;
  readonly preferredVw: number;
  readonly maxRem: number;
  readonly lineHeight: number;
  readonly letterSpacingEm: number;
}

export interface SpatialSurfaceValue {
  readonly level: ElevationLevel;
  readonly elevationPx: number;
  readonly backdropBlurPx: number;
  readonly ambientOcclusionAlpha: number;
  readonly ambientOcclusionSpreadPx: number;
  readonly specularDeltaL: number;
  readonly specularMode: SpecularMode;
  readonly backgroundDark: OklchColor;
  readonly backgroundLight: OklchColor;
}

export interface CompiledSpatialSurface extends SpatialSurfaceValue {
  readonly name: string;
  readonly specularHighlightDark: OklchColor;
  readonly specularHighlightLight: OklchColor;
  readonly description?: string;
}

export interface CompiledColorEntry {
  readonly key: string;
  readonly base: OklchColor;
  readonly statesDark: InteractiveColorStates;
  readonly statesLight: InteractiveColorStates;
  readonly description?: string;
}

export interface DirectionalLightVector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TokenAST {
  readonly version: string;
  readonly generatedAt: string;
  readonly lighting: DirectionalLightVector;
  readonly colors: readonly CompiledColorEntry[];
  readonly surfaces: readonly CompiledSpatialSurface[];
  readonly springs: readonly CompiledSpringToken[];
  readonly radii: Readonly<Record<string, DimensionValue>>;
  readonly typography: Readonly<Record<string, FluidTypographyValue>>;
}

export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly issues: readonly ValidationIssue[];
}
