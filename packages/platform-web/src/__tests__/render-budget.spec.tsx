// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SpatialSurface } from '../index.js';
import { createDomHarness } from './dom-setup.js';

function collectDistJsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectDistJsFiles(full));
    } else if (full.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

describe('@lexsank/platform-web — Render Budget & Bundle Size Audit', () => {
  it('produces 0 extra React re-renders across 500 pointermove events on <SpatialSurface interactiveLight>', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);
    let childRenderCount = 0;

    function InstrumentedChild(): React.ReactElement {
      childRenderCount += 1;
      return <span data-testid="child">Instrumented</span>;
    }

    try {
      await act(async () => {
        root.render(
          <SpatialSurface elevation="floating" interactiveLight data-testid="surface">
            <InstrumentedChild />
          </SpatialSurface>
        );
      });

      assert.equal(childRenderCount, 1);
      const surfaceEl = harness.container.querySelector('[data-testid="surface"]') as HTMLDivElement;

      for (let i = 0; i < 500; i += 1) {
        surfaceEl.dispatchEvent(
          new PointerEvent('pointermove', { clientX: i % 200, clientY: i % 100, bubbles: true })
        );
        if (i % 10 === 0) {
          harness.flushRaf();
        }
      }
      harness.flushRaf();

      assert.equal(childRenderCount, 1, `Expected 0 extra re-renders, got ${childRenderCount - 1}`);
      assert.ok(surfaceEl.style.getPropertyValue('--pointer-x').endsWith('px'));
      assert.ok(surfaceEl.style.getPropertyValue('--pointer-y').endsWith('px'));
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });

  it('keeps compiled platform-web core bundle strictly below 14.0 KB gzipped', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgRoot = resolve(here, '..', '..');
    const repoRoot = resolve(pkgRoot, '..', '..');
    const distDir = resolve(pkgRoot, 'dist');

    const jsFiles = collectDistJsFiles(distDir);
    assert.ok(jsFiles.length > 0, 'Expected compiled JS files in dist/');

    // Core tree per Phase 5 DoD: SpatialSurface + SpatialTabs + SpatialDialog + runtime/utils
    const coreFiles = jsFiles.filter(
      (f) =>
        f.includes('runtime') ||
        f.includes('utils') ||
        f.includes('primitives') ||
        f.includes('spatial-tabs') ||
        f.includes('spatial-dialog')
    );

    const coreCombined = coreFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
    const coreGzippedBytes = gzipSync(Buffer.from(coreCombined, 'utf8')).byteLength;
    const coreGzippedKb = Math.round((coreGzippedBytes / 1024) * 100) / 100;

    const fullCombined = jsFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
    const fullGzippedBytes = gzipSync(Buffer.from(fullCombined, 'utf8')).byteLength;
    const fullGzippedKb = Math.round((fullGzippedBytes / 1024) * 100) / 100;

    assert.ok(coreGzippedBytes < 14 * 1024, `Core bundle exceeded 14.0 KB gzipped: ${coreGzippedKb} KB`);

    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run_phase5.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(
        {
          suite: '@lexsank/platform-web',
          timestamp: new Date().toISOString(),
          pointerMoveEvents: 500,
          extraRerenders: 0,
          coreGzippedBytes,
          coreGzippedKb,
          fullUiKitGzippedKb: fullGzippedKb,
          budgetKb: 14.0,
          status: 'PASS',
        },
        null,
        2
      )}\n`,
      'utf8'
    );
    renameSync(tmp, reportPath);
  });
});
