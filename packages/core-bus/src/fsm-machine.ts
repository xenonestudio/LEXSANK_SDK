// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { AnyDomainEvent } from './types.js';

export interface TransitionResult<TStatus extends string, TContext extends object> {
  readonly status: TStatus;
  readonly context?: Partial<TContext>;
}

export type TransitionHandler<
  TStatus extends string,
  TContext extends object,
  TEvent extends AnyDomainEvent
> = (context: Readonly<TContext>, event: TEvent) => TransitionResult<TStatus, TContext>;

export type TransitionTable<
  TStatus extends string,
  TContext extends object,
  TEvent extends AnyDomainEvent
> = {
  readonly [S in TStatus]: {
    readonly [E in TEvent['type']]?: TransitionHandler<
      TStatus,
      TContext,
      Extract<TEvent, { type: E }>
    >;
  };
};

export interface FsmState<TStatus extends string, TContext extends object> {
  readonly status: TStatus;
  readonly context: Readonly<TContext>;
}

export function createFsmReducer<
  TStatus extends string,
  TContext extends object,
  TEvent extends AnyDomainEvent
>(
  table: TransitionTable<TStatus, TContext, TEvent>
): (state: Readonly<FsmState<TStatus, TContext>>, event: TEvent) => FsmState<TStatus, TContext> {
  return (
    state: Readonly<FsmState<TStatus, TContext>>,
    event: TEvent
  ): FsmState<TStatus, TContext> => {
    const stateTransitions = table[state.status];
    if (!stateTransitions) return state;

    const handler = stateTransitions[event.type as TEvent['type']] as
      | TransitionHandler<TStatus, TContext, TEvent>
      | undefined;

    if (!handler) {
      // Disallowed transition in the current state: deterministically ignored
      return state;
    }

    const result = handler(state.context, event);

    if (result.status === state.status && !result.context) {
      return state;
    }

    return {
      status: result.status,
      context: result.context ? { ...state.context, ...result.context } : state.context,
    };
  };
}
