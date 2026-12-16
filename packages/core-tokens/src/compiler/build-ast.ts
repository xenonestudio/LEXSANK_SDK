// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { clamp, computeDampingRatio, deriveInteractiveStates, round } from '../color-math.js';
import type {
  CompiledColorEntry,
  CompiledSpatialSurface,
  CompiledSpringToken,
  DimensionValue,
  DirectionalLightVector,
  FluidTypographyValue,
  OklchColor,
  SpatialSurfaceValue,
  SpringSpecValue,
  TokenAST,
} from '../types.js';
import { validateTokenDocument } from '../validator.js';

interface ResolverConfig {
  readonly version: string;
  readonly name: string;
  readonly sets: {
    readonly colors: string;
    readonly physics: string;
    readonly surfaces: string;
  };
  readonly targets: {
    readonly webCss: string;
    readonly androidKotlin: string;
    readonly astJson: string;
  };
}

interface RawTokenLeaf<T> {
  readonly $type: string;
  readonly $value: T;
  readonly $description?: string;
}

function readJsonFile(filePath: string): Record<string, unknown> {
  const raw = readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}

function collectLeaves<T>(
  node: Record<string, unknown>,
  expectedType: string,
  prefix: string,
  out: Array<{ key: string; leaf: RawTokenLeaf<T> }>
): void {
  if ('$type' in node && '$value' in node) {
    if (node.$type === expectedType) {
      out.push({ key: prefix, leaf: node as unknown as RawTokenLeaf<T> });
    }
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('$') || typeof v !== 'object' || v === null || Array.isArray(v)) continue;
    const nextKey = prefix ? `${prefix}.${k}` : k;
    collectLeaves(v as Record<string, unknown>, expectedType, nextKey, out);
  }
}

function buildSpecularHighlight(base: OklchColor, deltaL: number): OklchColor {
  return {
    l: round(clamp(base.l + deltaL, 0, 1), 4),
    c: round(clamp(base.c * 0.6, 0, 0.4), 4),
    h: base.h,
    alpha: deltaL > 0 ? round(clamp(0.06 + deltaL, 0, 0.35), 4) : 0,
  };
}

export function loadResolverConfig(resolverPath: string): ResolverConfig {
  return readJsonFile(resolverPath) as unknown as ResolverConfig;
}

export function buildTokenAST(resolverPath: string): TokenAST {
  const baseDir = dirname(resolverPath);
  const resolver = loadResolverConfig(resolverPath);

  const colorsDoc = readJsonFile(resolve(baseDir, resolver.sets.colors));
  const physicsDoc = readJsonFile(resolve(baseDir, resolver.sets.physics));
  const surfacesDoc = readJsonFile(resolve(baseDir, resolver.sets.surfaces));

  for (const [name, doc] of [
    ['colors', colorsDoc],
    ['physics', physicsDoc],
    ['surfaces', surfacesDoc],
  ] as const) {
    const result = validateTokenDocument(doc, name);
    if (!result.ok) {
      const formatted = result.issues.map((i) => `  - ${i.path}: ${i.message}`).join('\n');
      throw new Error(`Token validation failed in "${name}":\n${formatted}`);
    }
  }

  const rawColors: Array<{ key: string; leaf: RawTokenLeaf<OklchColor> }> = [];
  collectLeaves<OklchColor>(colorsDoc, 'color', '', rawColors);

  const accentPrimary = rawColors.find((c) => c.key === 'color.accent.primary')?.leaf.$value;
  const accentHue = accentPrimary?.h ?? 255;

  const rawSurfaces: Array<{ key: string; leaf: RawTokenLeaf<SpatialSurfaceValue> }> = [];
  collectLeaves<SpatialSurfaceValue>(surfacesDoc, 'spatialSurface', '', rawSurfaces);

  const canvasSurface = rawSurfaces.find((s) => s.leaf.$value.level === 'canvas')?.leaf.$value;
  const darkSurfaceL = canvasSurface?.backgroundDark.l ?? 0.14;
  const lightSurfaceL = canvasSurface?.backgroundLight.l ?? 0.97;

  const colors: CompiledColorEntry[] = rawColors.map(({ key, leaf }) => {
    const cleanKey = key.replace(/^color\./, '');
    const entry: CompiledColorEntry = {
      key: cleanKey,
      base: leaf.$value,
      statesDark: deriveInteractiveStates(leaf.$value, 'dark', accentHue, darkSurfaceL),
      statesLight: deriveInteractiveStates(leaf.$value, 'light', accentHue, lightSurfaceL),
      ...(leaf.$description !== undefined ? { description: leaf.$description } : {}),
    };
    return entry;
  });

  const surfaces: CompiledSpatialSurface[] = rawSurfaces.map(({ key, leaf }) => {
    const v = leaf.$value;
    return {
      ...v,
      name: key.replace(/^surface\./, ''),
      specularHighlightDark: buildSpecularHighlight(v.backgroundDark, v.specularDeltaL),
      specularHighlightLight: buildSpecularHighlight(v.backgroundLight, v.specularDeltaL),
      ...(leaf.$description !== undefined ? { description: leaf.$description } : {}),
    };
  });

  const rawSprings: Array<{ key: string; leaf: RawTokenLeaf<SpringSpecValue> }> = [];
  collectLeaves<SpringSpecValue>(physicsDoc, 'spring', '', rawSprings);

  const springs: CompiledSpringToken[] = rawSprings.map(({ key, leaf }) => ({
    name: key.replace(/^spring\./, ''),
    ...leaf.$value,
    dampingRatio: computeDampingRatio(leaf.$value),
    ...(leaf.$description !== undefined ? { description: leaf.$description } : {}),
  }));

  const rawRadii: Array<{ key: string; leaf: RawTokenLeaf<DimensionValue> }> = [];
  collectLeaves<DimensionValue>(physicsDoc, 'dimension', '', rawRadii);
  const radii: Record<string, DimensionValue> = {};
  for (const { key, leaf } of rawRadii) {
    radii[key.replace(/^radius\./, '')] = leaf.$value;
  }

  const rawTypo: Array<{ key: string; leaf: RawTokenLeaf<FluidTypographyValue> }> = [];
  collectLeaves<FluidTypographyValue>(physicsDoc, 'fluidTypography', '', rawTypo);
  const typography: Record<string, FluidTypographyValue> = {};
  for (const { key, leaf } of rawTypo) {
    typography[key.replace(/^typography\./, '')] = leaf.$value;
  }

  const lightingObj = surfacesDoc.lighting as { directionalVector?: DirectionalLightVector } | undefined;
  const lighting: DirectionalLightVector = lightingObj?.directionalVector ?? { x: 0, y: -1, z: 1 };

  return {
    version: resolver.version,
    generatedAt: new Date().toISOString(),
    lighting,
    colors,
    surfaces,
    springs,
    radii,
    typography,
  };
}
