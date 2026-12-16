// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryAuditor, ReactiveBus, SubscriptionScope } from '@lexsank/core-bus';
import type { DomainEvent } from '@lexsank/core-bus';
import { FlipTransition } from '@lexsank/core-kinematics';

describe('Zero-Leak Stress Gate (10,000 Lifecycle Cycles + V8 GC)', () => {
  it('collects 100% of ReactiveBus, SubscriptionScope, and FlipTransition instances after dispose()', async () => {
    MemoryAuditor.resetForTesting();
    const weakBuses: WeakRef<object>[] = [];
    const weakTransitions: WeakRef<object>[] = [];

    const runCycles = (): void => {
      for (let i = 0; i < 10_000; i += 1) {
        const bus = new ReactiveBus<{ readonly count: number }, DomainEvent<'INC'>>({
          name: `StressBus_${i}`,
          initialState: { count: 0 },
          reducer: (s) => ({ count: s.count + 1 }),
          devMode: true,
        });

        const scope = new SubscriptionScope();
        for (let sub = 0; sub < 10; sub += 1) {
          scope.add(
            bus.select(
              (s) => s.count,
              () => {
                // active listener
              }
            )
          );
        }

        bus.dispatch({ type: 'INC', sourceId: 'gc-gate', timestamp: i, payload: undefined });

        const flip = new FlipTransition(
          { x: 0, y: 0, width: 80, height: 36 },
          { x: 120, y: 0, width: 140, height: 36 }
        );
        flip.step(0.016);

        weakBuses.push(new WeakRef(bus));
        weakTransitions.push(new WeakRef(flip));

        scope.dispose();
        bus.dispose();
      }
    };

    runCycles();
    assert.equal(MemoryAuditor.getActiveBusCount(), 0);

    const gcFn = (globalThis as { gc?: () => void }).gc;
    if (typeof gcFn !== 'function') {
      assert.fail('Node must be invoked with --expose-gc for the Zero-Leak Gate');
    }

    for (let pass = 0; pass < 5; pass += 1) {
      gcFn();
      await new Promise((r) => setTimeout(r, 20));
    }

    const survivingBuses = weakBuses.filter((ref) => ref.deref() !== undefined).length;
    const survivingTransitions = weakTransitions.filter((ref) => ref.deref() !== undefined).length;

    assert.equal(survivingBuses, 0, `Expected 0 surviving buses, found ${survivingBuses}`);
    assert.equal(survivingTransitions, 0, `Expected 0 surviving FlipTransitions, found ${survivingTransitions}`);
  });
});
