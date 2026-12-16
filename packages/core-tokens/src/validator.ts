// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { ElevationLevel, SpecularMode, ValidationIssue, ValidationResult } from './types.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_LEVELS = new Set<ElevationLevel>(['canvas', 'sunken', 'raised', 'floating', 'overlay', 'top']);
const VALID_SPECULAR_MODES = new Set<SpecularMode>([
  'none',
  'bottom-inset',
  'top-inset',
  'perimeter-gradient',
  'full-border',
  'dynamic-pointer',
]);
const VALID_UNITS = new Set(['px', 'rem', 'dp']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function scanForbiddenKeys(node: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(node)) return;
  for (const key of Object.keys(node)) {
    if (FORBIDDEN_KEYS.has(key)) {
      issues.push({ path: `${path}.${key}`, message: `Forbidden prototype key "${key}"` });
      continue;
    }
    scanForbiddenKeys(node[key], path ? `${path}.${key}` : key, issues);
  }
}

export function validateOklch(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: 'Expected OKLCH color object' });
    return;
  }
  if (!isFiniteNumber(value.l) || value.l < 0 || value.l > 1) {
    issues.push({ path: `${path}.l`, message: 'Lightness L must be within [0, 1]' });
  }
  if (!isFiniteNumber(value.c) || value.c < 0 || value.c > 0.4) {
    issues.push({ path: `${path}.c`, message: 'Chroma C must be within [0, 0.4]' });
  }
  if (!isFiniteNumber(value.h) || value.h < 0 || value.h > 360) {
    issues.push({ path: `${path}.h`, message: 'Hue H must be within [0, 360]' });
  }
  if (value.alpha !== undefined && (!isFiniteNumber(value.alpha) || value.alpha < 0 || value.alpha > 1)) {
    issues.push({ path: `${path}.alpha`, message: 'Alpha must be within [0, 1]' });
  }
}

export function validateSpring(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: 'Expected spring object' });
    return;
  }
  if (!isFiniteNumber(value.stiffness) || value.stiffness <= 0) {
    issues.push({ path: `${path}.stiffness`, message: 'Spring stiffness must be > 0' });
  }
  if (!isFiniteNumber(value.damping) || value.damping <= 0) {
    issues.push({ path: `${path}.damping`, message: 'Spring damping must be > 0' });
  }
  if (!isFiniteNumber(value.mass) || value.mass <= 0) {
    issues.push({ path: `${path}.mass`, message: 'Spring mass must be > 0' });
  }
}

export function validateDimension(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: 'Expected dimension object' });
    return;
  }
  if (!isFiniteNumber(value.value)) {
    issues.push({ path: `${path}.value`, message: 'Dimension value must be a finite number' });
  }
  if (typeof value.unit !== 'string' || !VALID_UNITS.has(value.unit)) {
    issues.push({ path: `${path}.unit`, message: 'Dimension unit must be px, rem, or dp' });
  }
}

export function validateFluidTypography(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: 'Expected fluidTypography object' });
    return;
  }
  const positiveFields = ['minRem', 'preferredVw', 'maxRem', 'lineHeight'] as const;
  for (const field of positiveFields) {
    if (!isFiniteNumber(value[field]) || value[field] <= 0) {
      issues.push({ path: `${path}.${field}`, message: `${field} must be > 0` });
    }
  }
  if (!isFiniteNumber(value.letterSpacingEm)) {
    issues.push({ path: `${path}.letterSpacingEm`, message: 'letterSpacingEm must be a finite number' });
  }
}

export function validateSpatialSurface(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issues.push({ path, message: 'Expected spatialSurface object' });
    return;
  }
  if (typeof value.level !== 'string' || !VALID_LEVELS.has(value.level as ElevationLevel)) {
    issues.push({ path: `${path}.level`, message: 'Invalid elevation level' });
  }
  if (!isFiniteNumber(value.elevationPx) || value.elevationPx < -8 || value.elevationPx > 64) {
    issues.push({ path: `${path}.elevationPx`, message: 'elevationPx must be within [-8, 64]' });
  }
  if (!isFiniteNumber(value.backdropBlurPx) || value.backdropBlurPx < 0 || value.backdropBlurPx > 96) {
    issues.push({ path: `${path}.backdropBlurPx`, message: 'backdropBlurPx must be within [0, 96]' });
  }
  if (!isFiniteNumber(value.ambientOcclusionAlpha) || value.ambientOcclusionAlpha < 0 || value.ambientOcclusionAlpha > 1) {
    issues.push({ path: `${path}.ambientOcclusionAlpha`, message: 'ambientOcclusionAlpha must be within [0, 1]' });
  }
  if (!isFiniteNumber(value.ambientOcclusionSpreadPx) || value.ambientOcclusionSpreadPx < 0 || value.ambientOcclusionSpreadPx > 96) {
    issues.push({ path: `${path}.ambientOcclusionSpreadPx`, message: 'ambientOcclusionSpreadPx must be within [0, 96]' });
  }
  if (!isFiniteNumber(value.specularDeltaL) || value.specularDeltaL < 0 || value.specularDeltaL > 0.4) {
    issues.push({ path: `${path}.specularDeltaL`, message: 'specularDeltaL must be within [0, 0.4]' });
  }
  if (typeof value.specularMode !== 'string' || !VALID_SPECULAR_MODES.has(value.specularMode as SpecularMode)) {
    issues.push({ path: `${path}.specularMode`, message: 'Invalid specularMode' });
  }
  validateOklch(value.backgroundDark, `${path}.backgroundDark`, issues);
  validateOklch(value.backgroundLight, `${path}.backgroundLight`, issues);
}

export function validateTokenDocument(doc: unknown, docName: string): ValidationResult {
  const issues: ValidationIssue[] = [];
  if (!isRecord(doc)) {
    return { ok: false, issues: [{ path: docName, message: 'Token document must be a JSON object' }] };
  }
  scanForbiddenKeys(doc, docName, issues);

  const walk = (node: Record<string, unknown>, path: string): void => {
    if ('$type' in node && '$value' in node) {
      const tokenType = node.$type;
      if (tokenType === 'color') validateOklch(node.$value, `${path}.$value`, issues);
      else if (tokenType === 'spring') validateSpring(node.$value, `${path}.$value`, issues);
      else if (tokenType === 'dimension') validateDimension(node.$value, `${path}.$value`, issues);
      else if (tokenType === 'fluidTypography') validateFluidTypography(node.$value, `${path}.$value`, issues);
      else if (tokenType === 'spatialSurface') validateSpatialSurface(node.$value, `${path}.$value`, issues);
      else issues.push({ path: `${path}.$type`, message: `Unsupported token $type "${String(tokenType)}"` });
      return;
    }

    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') || key === 'lighting') continue;
      if (isRecord(child)) {
        walk(child, `${path}.${key}`);
      }
    }
  };

  walk(doc, docName);
  return { ok: issues.length === 0, issues };
}
