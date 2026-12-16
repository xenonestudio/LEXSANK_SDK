// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type KinematicProfile = 'snappy' | 'fluid' | 'spatial' | 'elastic' | 'instant';

export interface EventMeta {
  /** Indicates whether the action was triggered directly by human input (pointer/keyboard) */
  readonly isUserInitiated: boolean;
  /** Kinematic profile hint for the coupled physics engine */
  readonly kinematicProfile?: KinematicProfile;
  /** Screen-space origin coordinates for spatial transitions or pointer light ripples */
  readonly origin?: Readonly<{ x: number; y: number }>;
}

export interface AnyDomainEvent {
  readonly type: string;
  readonly sourceId: string;
  readonly timestamp: number;
  readonly payload?: unknown;
  readonly meta?: EventMeta;
}

export interface DomainEvent<TType extends string = string, TPayload = void> extends AnyDomainEvent {
  readonly type: TType;
  readonly sourceId: string;
  readonly timestamp: number;
  readonly payload: TPayload;
  readonly meta?: EventMeta;
}

export type Unsubscribe = () => void;

export type Selector<TState, TSlice> = (state: Readonly<TState>) => TSlice;

export type EqualityFn<TSlice> = (prev: TSlice, next: TSlice) => boolean;

export type StateListener<TSlice> = (next: TSlice, prev: TSlice) => void;

export type EventMiddleware<TState, TEvent extends AnyDomainEvent> = (
  event: TEvent,
  currentState: Readonly<TState>,
  nextState: Readonly<TState>
) => void;

export interface AuditableBus {
  readonly busId: string;
}

/**
 * Shallow object equality comparator for selector slices returning small records.
 */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(recB, key) || !Object.is(recA[key], recB[key])) {
      return false;
    }
  }
  return true;
}
