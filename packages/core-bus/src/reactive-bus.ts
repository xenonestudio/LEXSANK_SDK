// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { MemoryAuditor } from './memory-auditor.js';
import type {
  AnyDomainEvent,
  AuditableBus,
  EqualityFn,
  EventMiddleware,
  Selector,
  StateListener,
  Unsubscribe,
} from './types.js';

interface SubscriberEntry<TState, TSlice> {
  readonly id: symbol;
  readonly selector: Selector<TState, TSlice>;
  readonly listener: StateListener<TSlice>;
  readonly equalityFn: EqualityFn<TSlice>;
  lastSlice: TSlice;
}

export interface ReactiveBusOptions<TState extends object, TEvent extends AnyDomainEvent> {
  readonly name: string;
  readonly initialState: TState;
  readonly reducer: (state: Readonly<TState>, event: TEvent) => TState;
  readonly middlewares?: ReadonlyArray<EventMiddleware<TState, TEvent>>;
  readonly devMode?: boolean;
}

let fallbackCounter = 0;

function nextBusSuffix(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  fallbackCounter += 1;
  return fallbackCounter.toString(36).padStart(8, '0');
}

export class ReactiveBus<TState extends object, TEvent extends AnyDomainEvent> implements AuditableBus {
  private state: TState;
  private readonly reducer: (state: Readonly<TState>, event: TEvent) => TState;
  private readonly middlewares: ReadonlyArray<EventMiddleware<TState, TEvent>>;
  private readonly subscribers = new Map<symbol, SubscriberEntry<TState, unknown>>();
  private readonly eventQueue: TEvent[] = [];
  private isDispatching = false;
  private isDisposed = false;
  private readonly devMode: boolean;
  public readonly busId: string;

  constructor(options: ReactiveBusOptions<TState, TEvent>) {
    this.busId = `${options.name}_${nextBusSuffix()}`;
    this.devMode = options.devMode ?? false;
    this.reducer = options.reducer;
    this.middlewares = options.middlewares ?? [];
    this.state = this.devMode ? Object.freeze({ ...options.initialState }) : options.initialState;

    if (this.devMode) {
      MemoryAuditor.registerBus(this);
    }
  }

  public getSnapshot(): Readonly<TState> {
    return this.state;
  }

  public get activeSubscriberCount(): number {
    return this.subscribers.size;
  }

  public get disposed(): boolean {
    return this.isDisposed;
  }

  public dispatch(event: TEvent): void {
    if (this.isDisposed) {
      if (this.devMode) {
        console.warn(`[ReactiveBus:${this.busId}] Ignorando evento '${event.type}' en bus destruido.`);
      }
      return;
    }

    this.eventQueue.push(event);

    if (this.isDispatching) {
      return;
    }

    this.isDispatching = true;
    try {
      let head = 0;
      while (head < this.eventQueue.length) {
        const currentEvent = this.eventQueue[head++];
        if (currentEvent !== undefined && !this.isDisposed) {
          this.processSingleEvent(currentEvent);
        }
      }
      this.eventQueue.length = 0;
    } finally {
      this.isDispatching = false;
    }
  }

  private processSingleEvent(event: TEvent): void {
    const prevState = this.state;
    const rawNextState = this.reducer(prevState, event);

    if (Object.is(prevState, rawNextState)) {
      return;
    }

    const nextState = this.devMode ? Object.freeze({ ...rawNextState }) : rawNextState;
    this.state = nextState;

    for (const middleware of this.middlewares) {
      middleware(event, prevState, nextState);
    }

    // Snapshot entries to tolerate dynamic unsubscriptions during notification
    const entries = Array.from(this.subscribers.values());
    for (const entry of entries) {
      if (this.isDisposed || !this.subscribers.has(entry.id)) continue;

      const nextSlice = entry.selector(nextState);
      if (!entry.equalityFn(entry.lastSlice, nextSlice)) {
        const prevSlice = entry.lastSlice;
        entry.lastSlice = nextSlice;
        entry.listener(nextSlice, prevSlice);
      }
    }
  }

  public select<TSlice>(
    selector: Selector<TState, TSlice>,
    listener: StateListener<TSlice>,
    equalityFn: EqualityFn<TSlice> = Object.is
  ): Unsubscribe {
    if (this.isDisposed) {
      return () => {};
    }

    const id = Symbol('subscriber');
    const initialSlice = selector(this.state);

    const entry: SubscriberEntry<TState, TSlice> = {
      id,
      selector,
      listener,
      equalityFn,
      lastSlice: initialSlice,
    };

    this.subscribers.set(id, entry as SubscriberEntry<TState, unknown>);

    return () => {
      this.subscribers.delete(id);
    };
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.eventQueue.length = 0;
    this.subscribers.clear();

    if (this.devMode) {
      MemoryAuditor.markDisposed(this.busId, this);
    }
  }
}
