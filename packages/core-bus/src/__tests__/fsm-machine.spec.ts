// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ReactiveBus, createFsmReducer } from '../index.js';
import type { DomainEvent, FsmState } from '../index.js';

type OverlayStatus = 'closed' | 'opening' | 'open' | 'closing';

interface OverlayContext {
  readonly triggerId: string | null;
  readonly pointerOrigin: Readonly<{ x: number; y: number }> | null;
  readonly activeLayerZ: number;
}

type OverlayEvent =
  | DomainEvent<'OPEN_REQUESTED', { triggerId: string; origin?: Readonly<{ x: number; y: number }> }>
  | DomainEvent<'OPEN_ANIMATION_COMPLETED'>
  | DomainEvent<'CLOSE_REQUESTED', { reason: 'escape' | 'backdrop' | 'programmatic' }>
  | DomainEvent<'CLOSE_ANIMATION_COMPLETED'>;

const overlayReducer = createFsmReducer<OverlayStatus, OverlayContext, OverlayEvent>({
  closed: {
    OPEN_REQUESTED: (_ctx, evt) => ({
      status: 'opening',
      context: {
        triggerId: evt.payload.triggerId,
        pointerOrigin: evt.payload.origin ?? null,
        activeLayerZ: 16,
      },
    }),
  },
  opening: {
    OPEN_ANIMATION_COMPLETED: () => ({ status: 'open' }),
    CLOSE_REQUESTED: () => ({ status: 'closing' }),
  },
  open: {
    CLOSE_REQUESTED: () => ({ status: 'closing' }),
  },
  closing: {
    CLOSE_ANIMATION_COMPLETED: () => ({
      status: 'closed',
      context: { triggerId: null, pointerOrigin: null, activeLayerZ: 0 },
    }),
    OPEN_REQUESTED: (ctx, evt) => ({
      status: 'opening',
      context: {
        triggerId: evt.payload.triggerId,
        pointerOrigin: evt.payload.origin ?? ctx.pointerOrigin,
      },
    }),
  },
});

describe('@lexsank/core-bus — Deterministic FSM', () => {
  it('enforces valid Overlay transitions and ignores impossible ones without state churn', () => {
    const initial: FsmState<OverlayStatus, OverlayContext> = {
      status: 'closed',
      context: { triggerId: null, pointerOrigin: null, activeLayerZ: 0 },
    };

    const bus = new ReactiveBus<FsmState<OverlayStatus, OverlayContext>, OverlayEvent>({
      name: 'OverlayDialog',
      initialState: initial,
      reducer: overlayReducer,
    });

    let statusChanges = 0;
    bus.select(
      (s) => s.status,
      () => {
        statusChanges += 1;
      }
    );

    // Impossible transition: CLOSE_REQUESTED while closed -> ignored
    const snapBefore = bus.getSnapshot();
    bus.dispatch({
      type: 'CLOSE_REQUESTED',
      sourceId: 'esc',
      timestamp: 1,
      payload: { reason: 'escape' },
    });
    assert.strictEqual(bus.getSnapshot(), snapBefore);
    assert.equal(statusChanges, 0);

    // closed -> opening
    bus.dispatch({
      type: 'OPEN_REQUESTED',
      sourceId: 'btn-open',
      timestamp: 2,
      payload: { triggerId: 'btn-open', origin: { x: 120, y: 240 } },
    });
    assert.equal(bus.getSnapshot().status, 'opening');
    assert.equal(bus.getSnapshot().context.triggerId, 'btn-open');

    // In-flight interruption: opening -> closing
    bus.dispatch({
      type: 'CLOSE_REQUESTED',
      sourceId: 'esc',
      timestamp: 3,
      payload: { reason: 'escape' },
    });
    assert.equal(bus.getSnapshot().status, 'closing');

    // Instant re-open while closing: closing -> opening (preserves portal)
    bus.dispatch({
      type: 'OPEN_REQUESTED',
      sourceId: 'btn-open',
      timestamp: 4,
      payload: { triggerId: 'btn-open' },
    });
    assert.equal(bus.getSnapshot().status, 'opening');
    assert.deepEqual(bus.getSnapshot().context.pointerOrigin, { x: 120, y: 240 });

    // opening -> open -> closing -> closed
    bus.dispatch({ type: 'OPEN_ANIMATION_COMPLETED', sourceId: 'kinematics', timestamp: 5, payload: undefined });
    assert.equal(bus.getSnapshot().status, 'open');

    bus.dispatch({
      type: 'CLOSE_REQUESTED',
      sourceId: 'backdrop',
      timestamp: 6,
      payload: { reason: 'backdrop' },
    });
    assert.equal(bus.getSnapshot().status, 'closing');

    bus.dispatch({ type: 'CLOSE_ANIMATION_COMPLETED', sourceId: 'kinematics', timestamp: 7, payload: undefined });
    assert.equal(bus.getSnapshot().status, 'closed');
    assert.equal(bus.getSnapshot().context.pointerOrigin, null);
    assert.equal(statusChanges, 6);

    bus.dispose();
  });
});
