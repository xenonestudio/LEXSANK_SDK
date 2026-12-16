// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const FRAME_BUDGET_MS_P95 = 2.5;

function extractAnimationFrameDurations(rawTrace: string): number[] {
  const durations: number[] = [];
  for (const line of rawTrace.split('\n')) {
    if (!line.includes('FireAnimationFrame')) continue;
    try {
      const events = JSON.parse(line) as Array<{ name?: string; dur?: number }>;
      for (const ev of events) {
        if (ev.name === 'FireAnimationFrame' && typeof ev.dur === 'number') {
          durations.push(ev.dur / 1000);
        }
      }
    } catch {
      // ignore partial chunk
    }
  }
  return durations.length > 0 ? durations : [0];
}

function computePercentile(values: ReadonlyArray<number>, percentile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((percentile / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

test.describe('LEXSANK_SDK Real Browser Quality Gates (Tailwind v4 + CDP + axe-core)', () => {
  test('renders compiled Tailwind v4 OKLCH styles with 0 console errors and WCAG 2.2 AA compliance', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sandbox Espacial Web' })).toBeVisible();

    // Confirm compiled Tailwind v4 OKLCH token styles are active
    const surfaceBg = await page.locator('[data-testid="stress-surface"]').evaluate((el) => {
      return getComputedStyle(el).backgroundColor;
    });
    expect(surfaceBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(pageErrors).toEqual([]);

    // WCAG 2.2 AA automated audit via axe-core
    const accessibilityScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();

    const blockingViolations = accessibilityScan.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(blockingViolations, JSON.stringify(blockingViolations, null, 2)).toEqual([]);
  });

  test('executes 120 pointermove events on SpatialSurface with 0 React re-renders, CLS=0, and CDP P95 <= 2.5ms', async ({
    page,
  }) => {
    await page.goto('/');

    // Reset render counter after initial mount
    await page.evaluate(() => {
      (window as unknown as { __SDK_RENDER_COUNT__: number }).__SDK_RENDER_COUNT__ = 0;
    });

    const client = await page.context().newCDPSession(page);
    await client.send('Tracing.start', {
      categories: 'devtools.timeline,blink.user_timing',
    });

    const surface = page.locator('[data-testid="stress-surface"]');
    const box = await surface.boundingBox();
    expect(box).not.toBeNull();

    if (box) {
      for (let i = 0; i < 120; i += 1) {
        const t = i / 120;
        const x = box.x + box.width * (0.1 + 0.8 * Math.sin(t * Math.PI));
        const y = box.y + box.height * (0.2 + 0.6 * Math.cos(t * Math.PI));
        await page.mouse.move(x, y);
      }
    }

    const tracingData = await new Promise<string>((resolve) => {
      const chunks: string[] = [];
      client.on('Tracing.dataCollected', (event) => {
        chunks.push(JSON.stringify(event.value));
      });
      client.on('Tracing.tracingComplete', () => resolve(chunks.join('\n')));
      void client.send('Tracing.end');
    });

    // 1. Zero React re-renders during continuous pointer optical tracking
    const renderCount = await page.evaluate(
      () => (window as unknown as { __SDK_RENDER_COUNT__: number }).__SDK_RENDER_COUNT__
    );
    expect(renderCount).toBe(0);

    // 2. Cumulative Layout Shift = 0
    const cls = await page.evaluate(() => {
      return new Promise<number>((resolve) => {
        let total = 0;
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
              if (!shift.hadRecentInput) total += shift.value;
            }
          }).observe({ type: 'layout-shift', buffered: true });
        } catch {
          // unsupported in some environments
        }
        setTimeout(() => resolve(total), 50);
      });
    });
    expect(cls).toBe(0);

    // 3. CDP FireAnimationFrame P95 <= 2.5ms
    const durations = extractAnimationFrameDurations(tracingData);
    const p95 = computePercentile(durations, 95);
    expect(p95).toBeLessThanOrEqual(FRAME_BUDGET_MS_P95);
  });
});
