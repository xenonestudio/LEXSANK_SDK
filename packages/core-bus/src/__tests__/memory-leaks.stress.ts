// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MemoryAuditor, ReactiveBus, SubscriptionScope } from '../index.js';
import type { DomainEvent } from '../index.js';

interface CounterState {
  readonly count: number;
}

type CounterEvent = DomainEvent<'INC', { by: number }>;

const counterReducer = (state: Readonly<CounterState>, event: CounterEvent): CounterState =>
  event.type === 'INC' ? { count: state.count + event.payload.by } : state;

describe('@lexsank/core-bus — Memory Hygiene & 10,000-Cycle Stress', () => {
  it('releases resources in strict LIFO order and honors AbortSignal binding', () => {
    const order: number[] = [];
    const scope = new SubscriptionScope();
    const controller = new AbortController();

    scope.add(() => order.push(1));
    scope.add(() => order.push(2));
    scope.add(() => order.push(3));
    scope.bindAbortSignal(controller.signal);

    controller.abort();

    assert.equal(scope.disposed, true);
    assert.equal(scope.size, 0);
    assert.deepEqual(order, [3, 2, 1]);
  });

  it('survives 10,000 mount/unmount cycles with 25 subscribers each (250,000 subscriptions) and 0 leaks', () => {
    MemoryAuditor.resetForTesting();
    const CYCLES = 10_000;
    const SUBS_PER_BUS = 25;
    let totalNotifications = 0;

    const startMs = performance.now();

    for (let i = 0; i < CYCLES; i += 1) {
      const bus = new ReactiveBus<CounterState, CounterEvent>({
        name: 'StressBus',
        initialState: { count: 0 },
        reducer: counterReducer,
        devMode: true,
      });

      const scope = new SubscriptionScope();
      for (let s = 0; s < SUBS_PER_BUS; s += 1) {
        scope.add(
          bus.select(
            (st) => st.count,
            () => {
              totalNotifications += 1;
            }
          )
        );
      }

      bus.dispatch({
        type: 'INC',
        sourceId: 'stress',
        timestamp: i,
        payload: { by: 1 },
      });

      scope.dispose();
      assert.equal(bus.activeSubscriberCount, 0);
      bus.dispose();
    }

    const durationMs = Math.round((performance.now() - startMs) * 100) / 100;

    assert.equal(totalNotifications, CYCLES * SUBS_PER_BUS);
    assert.equal(MemoryAuditor.getActiveBusCount(), 0);
    assert.equal(MemoryAuditor.getDetectedLeakCount(), 0);

    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, '..', '..', '..', '..');
    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run_phase2.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(
        {
          suite: '@lexsank/core-bus',
          timestamp: new Date().toISOString(),
          cycles: CYCLES,
          subscriptionsTotal: CYCLES * SUBS_PER_BUS,
          durationMs,
          activeBusCount: MemoryAuditor.getActiveBusCount(),
          detectedLeaks: MemoryAuditor.getDetectedLeakCount(),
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
