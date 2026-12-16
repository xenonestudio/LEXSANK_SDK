// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryAuditor, ReactiveBus, shallowEqual } from '../index.js';
import type { DomainEvent } from '../index.js';

interface ListState {
  readonly hoveredId: string | null;
  readonly selectedId: string | null;
  readonly log: readonly string[];
}

type ListEvent =
  | DomainEvent<'HOVER', { id: string | null }>
  | DomainEvent<'SELECT', { id: string }>
  | DomainEvent<'AUDIT_MARK', { tag: string }>;

function listReducer(state: Readonly<ListState>, event: ListEvent): ListState {
  switch (event.type) {
    case 'HOVER':
      if (state.hoveredId === event.payload.id) return state;
      return { ...state, hoveredId: event.payload.id };
    case 'SELECT':
      if (state.selectedId === event.payload.id) return state;
      return { ...state, selectedId: event.payload.id, log: [...state.log, `SELECT:${event.payload.id}`] };
    case 'AUDIT_MARK':
      return { ...state, log: [...state.log, `MARK:${event.payload.tag}`] };
  }
}

describe('@lexsank/core-bus — ReactiveBus', () => {
  it('isolates selector slices across 1,000 unrelated hover events (0 spurious notifications)', () => {
    const bus = new ReactiveBus<ListState, ListEvent>({
      name: 'TabsIsolation',
      initialState: { hoveredId: null, selectedId: 'tab-1', log: [] },
      reducer: listReducer,
    });

    let selectedCalls = 0;
    let hoveredCalls = 0;

    const unsubSelected = bus.select(
      (s) => s.selectedId,
      () => {
        selectedCalls += 1;
      }
    );
    const unsubHovered = bus.select(
      (s) => s.hoveredId,
      () => {
        hoveredCalls += 1;
      }
    );

    for (let i = 0; i < 1000; i += 1) {
      bus.dispatch({
        type: 'HOVER',
        sourceId: 'pointer',
        timestamp: i,
        payload: { id: `tab-${i % 10}` },
        meta: { isUserInitiated: true, kinematicProfile: 'snappy' },
      });
    }

    assert.equal(selectedCalls, 0);
    assert.equal(hoveredCalls, 1000);

    unsubSelected();
    unsubHovered();
    bus.dispose();
  });

  it('preserves strict FIFO ordering on synchronous re-entrant dispatches', () => {
    const observedOrder: string[] = [];
    const bus = new ReactiveBus<ListState, ListEvent>({
      name: 'ReentrantFifo',
      initialState: { hoveredId: null, selectedId: null, log: [] },
      reducer: listReducer,
    });

    bus.select(
      (s) => s.selectedId,
      (next) => {
        observedOrder.push(`listener1:selected=${String(next)}`);
        if (next === 'a') {
          bus.dispatch({
            type: 'AUDIT_MARK',
            sourceId: 'listener1',
            timestamp: 2,
            payload: { tag: 'after-a' },
          });
          bus.dispatch({
            type: 'SELECT',
            sourceId: 'listener1',
            timestamp: 3,
            payload: { id: 'b' },
          });
        }
      }
    );

    bus.select(
      (s) => s.log.length,
      (len) => {
        const last = bus.getSnapshot().log[len - 1];
        observedOrder.push(`listener2:log=${String(last)}`);
      }
    );

    bus.dispatch({
      type: 'SELECT',
      sourceId: 'user',
      timestamp: 1,
      payload: { id: 'a' },
    });

    assert.deepEqual(bus.getSnapshot().log, ['SELECT:a', 'MARK:after-a', 'SELECT:b']);
    assert.deepEqual(observedOrder, [
      'listener1:selected=a',
      'listener2:log=SELECT:a',
      'listener2:log=MARK:after-a',
      'listener1:selected=b',
      'listener2:log=SELECT:b',
    ]);

    bus.dispose();
  });

  it('freezes snapshots in devMode, supports shallowEqual, and safely ignores post-dispose dispatches', () => {
    MemoryAuditor.resetForTesting();
    const middlewareEvents: string[] = [];
    const bus = new ReactiveBus<ListState, ListEvent>({
      name: 'DevFreeze',
      initialState: { hoveredId: null, selectedId: 'x', log: [] },
      reducer: listReducer,
      devMode: true,
      middlewares: [(evt) => middlewareEvents.push(evt.type)],
    });

    assert.equal(Object.isFrozen(bus.getSnapshot()), true);
    assert.equal(MemoryAuditor.getActiveBusCount(), 1);

    let pairCalls = 0;
    bus.select(
      (s) => ({ sel: s.selectedId }),
      () => {
        pairCalls += 1;
      },
      shallowEqual
    );

    bus.dispatch({ type: 'HOVER', sourceId: 'u', timestamp: 1, payload: { id: 'item-1' } });
    assert.equal(pairCalls, 0);
    assert.deepEqual(middlewareEvents, ['HOVER']);

    bus.dispose();
    assert.equal(bus.disposed, true);
    assert.equal(bus.activeSubscriberCount, 0);
    assert.equal(MemoryAuditor.getActiveBusCount(), 0);

    // Post-dispose dispatch must be a safe no-op
    bus.dispatch({ type: 'SELECT', sourceId: 'u', timestamp: 2, payload: { id: 'y' } });
    assert.equal(bus.getSnapshot().selectedId, 'x');
  });
});
