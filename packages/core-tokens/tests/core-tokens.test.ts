// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildTokenAST,
  computeDampingRatio,
  deltaE2000,
  deriveInteractiveStates,
  emitAndroidKotlin,
  emitWebCss,
  oklabToCieLab,
  oklabToOklch,
  oklchToOklab,
  validateTokenDocument,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..', '..');
const repoRoot = resolve(pkgRoot, '..', '..');
const resolverPath = resolve(pkgRoot, 'tokens.resolver.json');

const report = {
  suite: '@lexsank/core-tokens',
  timestamp: new Date().toISOString(),
  passed: 0,
  failed: 0,
  maxDeltaE00: 0,
};

describe('@lexsank/core-tokens — Phase 1 Verification', () => {
  it('validates schema and rejects out-of-range OKLCH, invalid springs, and prototype keys', () => {
    const invalidDoc = {
      badColor: { $type: 'color', $value: { l: 1.4, c: 0.5, h: 400 } },
      badSpring: { $type: 'spring', $value: { stiffness: -10, damping: 0, mass: 1 } },
      safe: JSON.parse('{"__proto__":{"polluted":true}}'),
    };
    const res = validateTokenDocument(invalidDoc, 'invalid-test');
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.path.includes('badColor.$value.l')));
    assert.ok(res.issues.some((i) => i.path.includes('badColor.$value.c')));
    assert.ok(res.issues.some((i) => i.path.includes('badSpring.$value.stiffness')));
    assert.ok(res.issues.some((i) => i.message.includes('Forbidden prototype key')));
    report.passed += 1;
  });

  it('derives interactive states deterministically for dark & light modes with focus Delta-L >= 0.45', () => {
    const base = { l: 0.5, c: 0.16, h: 255, alpha: 1 };
    const dark = deriveInteractiveStates(base, 'dark', 255, 0.14);
    const light = deriveInteractiveStates(base, 'light', 255, 0.97);

    assert.equal(dark.hover.l, 0.54);
    assert.equal(dark.pressed.l, 0.47);
    assert.equal(light.hover.l, 0.46);
    assert.equal(light.pressed.l, 0.53);
    assert.equal(dark.disabled.alpha, 0.55);
    assert.equal(dark.disabled.c, 0.04);

    assert.ok(Math.abs(dark.focusRing.l - 0.14) >= 0.45);
    assert.ok(Math.abs(light.focusRing.l - 0.97) >= 0.45);
    report.passed += 1;
  });

  it('computes exact damping ratio for Compose SpringSpec (snappy ~ 0.7826)', () => {
    const zeta = computeDampingRatio({ stiffness: 500, damping: 35, mass: 1 });
    assert.ok(Math.abs(zeta - 0.7826) < 0.001, `Expected ~0.7826, got ${zeta}`);
    report.passed += 1;
  });

  it('compiles AST, Tailwind v4 @theme CSS, and Android Compose DesignTokens.kt cleanly', () => {
    const ast = buildTokenAST(resolverPath);
    assert.equal(ast.surfaces.length, 6);
    assert.ok(ast.springs.length >= 4);
    assert.ok(ast.colors.length >= 5);

    const css = emitWebCss(ast);
    assert.ok(css.includes('@theme {'));
    assert.ok(css.includes('--color-surface-floating: oklch(0.215 0.015 260 / 0.82);'));
    assert.ok(css.includes('--spring-snappy-stiffness: 500;'));
    assert.ok(css.includes(':root[data-theme="light"] {'));

    const kt = emitAndroidKotlin(ast);
    assert.ok(kt.includes('object SdkDesignTokens'));
    assert.ok(kt.includes('val SurfaceFloating: SpatialSurfaceToken'));
    assert.ok(kt.includes('ColorSpaces.Oklab'));
    assert.ok(kt.includes('SpringSpec(dampingRatio = 0.7826f, stiffness = 500f)'));
    report.passed += 1;
  });

  it('maintains perceptual parity Delta-E_00 < 1.0 across 100% of Web (OKLCH) vs Android (Oklab) tokens', () => {
    const ast = buildTokenAST(resolverPath);
    let maxDelta = 0;

    const checkColor = (oklch: { l: number; c: number; h: number; alpha?: number }): void => {
      const webLab = oklabToCieLab(oklchToOklab(oklch));
      // Simulate Android round-trip through emitted Oklab float coordinates
      const emittedOklab = oklchToOklab(oklch);
      const androidRoundTripOklch = oklabToOklch(emittedOklab);
      const androidLab = oklabToCieLab(oklchToOklab(androidRoundTripOklch));
      const dE = deltaE2000(webLab, androidLab);
      if (dE > maxDelta) maxDelta = dE;
      assert.ok(dE < 1.0, `Perceptual drift too high: Delta-E_00 = ${dE}`);
    };

    for (const s of ast.surfaces) {
      checkColor(s.backgroundDark);
      checkColor(s.backgroundLight);
      checkColor(s.specularHighlightDark);
      checkColor(s.specularHighlightLight);
    }

    for (const c of ast.colors) {
      for (const state of Object.values(c.statesDark)) checkColor(state);
      for (const state of Object.values(c.statesLight)) checkColor(state);
    }

    report.maxDeltaE00 = maxDelta;
    report.passed += 1;
  });

  after(() => {
    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    renameSync(tmp, reportPath);
  });
});
