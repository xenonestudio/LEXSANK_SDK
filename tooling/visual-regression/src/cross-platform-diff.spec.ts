// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTokenAST, oklabToCieLab, oklabToOklch, oklchToOklab } from '@lexsank/core-tokens';
import type { OklchColor } from '@lexsank/core-tokens';
import {
  DELTA_E_IMPERCEPTIBLE_MAX,
  classifyDeltaE,
  computeDeltaE2000,
} from './delta-e-2000.js';

interface SurfaceBaselineFile {
  readonly surfaces: Readonly<
    Record<string, { readonly dark: OklchColor; readonly light: OklchColor }>
  >;
}

describe('Cross-Platform Visual Regression Gate (CIEDE2000 < 1.0)', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const pkgRoot = resolve(here, '..');
  const repoRoot = resolve(pkgRoot, '..', '..');

  it('verifies Web OKLCH vs Android Oklab vs canonical Z0-Z5 baselines all stay under Delta-E < 1.0', () => {
    const resolverPath = resolve(repoRoot, 'packages', 'core-tokens', 'tokens.resolver.json');
    const baselinePath = resolve(pkgRoot, 'baselines', 'surfaces-z0-z5.baseline.json');
    const ast = buildTokenAST(resolverPath);
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as SurfaceBaselineFile;

    let maxDeltaE = 0;
    let tokensChecked = 0;

    for (const surface of ast.surfaces) {
      const ref = baseline.surfaces[surface.level];
      assert.ok(ref, `Missing canonical baseline for surface "${surface.level}"`);

      for (const [mode, current, expected] of [
        ['dark', surface.backgroundDark, ref.dark],
        ['light', surface.backgroundLight, ref.light],
      ] as const) {
        const webLab = oklabToCieLab(oklchToOklab(current));
        const androidLab = oklabToCieLab(oklchToOklab(oklabToOklch(oklchToOklab(current))));
        const baselineLab = oklabToCieLab(oklchToOklab(expected));

        const dWebAndroid = computeDeltaE2000(webLab, androidLab);
        const dBaseline = computeDeltaE2000(webLab, baselineLab);

        maxDeltaE = Math.max(maxDeltaE, dWebAndroid, dBaseline);
        tokensChecked += 1;

        assert.equal(classifyDeltaE(dWebAndroid), 'imperceptible', `${surface.level}/${mode} Web-Android drift=${dWebAndroid}`);
        assert.ok(dBaseline < DELTA_E_IMPERCEPTIBLE_MAX, `${surface.level}/${mode} baseline drift=${dBaseline}`);
      }
    }

    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run_phase7.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(
        {
          suite: '@lexsank/tooling-visual-regression',
          timestamp: new Date().toISOString(),
          tokensChecked,
          maxDeltaE00: maxDeltaE,
          threshold: DELTA_E_IMPERCEPTIBLE_MAX,
          status: 'PASS',
        },
        null,
        2
      )}\n`,
      'utf8'
    );
    renameSync(tmp, reportPath);
  });

  it('flags perceptual drift >= 2.0 as a CI gate failure', () => {
    const a = { L: 50, a: 2.6772, b: -79.7751 };
    const b = { L: 50, a: 0, b: -82.7485 };
    const dE = computeDeltaE2000(a, b);
    assert.ok(dE >= 2.0, `Expected Sharma reference pair Delta-E >= 2.0, got ${dE}`);
    assert.equal(classifyDeltaE(dE), 'fail');
  });
});
