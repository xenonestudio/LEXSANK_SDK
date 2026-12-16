// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type {
  AnyDomainEvent,
  AuditableBus,
  DomainEvent,
  EqualityFn,
  EventMeta,
  EventMiddleware,
  KinematicProfile,
  Selector,
  StateListener,
  Unsubscribe,
} from './types.js';
export { shallowEqual } from './types.js';

export type { ReactiveBusOptions } from './reactive-bus.js';
export { ReactiveBus } from './reactive-bus.js';

export type { FsmState, TransitionHandler, TransitionResult, TransitionTable } from './fsm-machine.js';
export { createFsmReducer } from './fsm-machine.js';

export { SubscriptionScope } from './subscription-scope.js';
export { MemoryAuditor } from './memory-auditor.js';
export { redactSensitivePayload } from './privacy.js';
