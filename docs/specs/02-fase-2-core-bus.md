# Fase 2: Arquitectura Reactiva, Bus de Eventos y Ciclo de Vida (`@sdk/core-bus`)

## 1. Propósito y Fronteras Arquitectónicas

El paquete `@sdk/core-bus` constituye el sistema nervioso central del SDK. Su responsabilidad es gestionar el estado lógico de cada instancia de componente de forma completamente **agnóstica a la plataforma** (cero dependencias de DOM, React, Kotlin/Android UI o frameworks externos), garantizando:

1. **Aislamiento por Instancia**: Cada componente compuesto (ej. `Tabs`, `Dialog`, `Select`, `CommandMenu`) instancia su propio `ReactiveBus` encapsulado, evitando colisiones globales y permitiendo múltiples instancias simultáneas en pantalla.
2. **Inmutabilidad y Determinismo**: El estado solo muta mediante el despacho de eventos tipados hacia una función de transición pura (FSM/Reducer).
3. **Suscripciones Granulares ($O(1)$)**: Los subcomponentes se suscriben únicamente a las porciones (*slices*) de estado que necesitan mediante selectores con comparadores de igualdad estricta o superficial, evitando propagaciones en cascada.
4. **Higiene de Memoria Garantizada**: La liberación de memoria no depende de la disciplina manual del desarrollador consumidor; el bus incorpora ámbitos de suscripción (`SubscriptionScope`) y detección activa de huérfanos mediante `WeakRef` y `FinalizationRegistry`.

---

## 2. Estructura Interna del Paquete `@sdk/core-bus`

```text
packages/core-bus/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts                     # Exportaciones públicas del contrato
    ├── types.ts                     # Definiciones de DomainEvent, Unsubscribe, Selector, EqualityFn
    ├── reactive-bus.ts              # Implementación core del Bus Reactivo con batching y selectors
    ├── fsm-machine.ts               # Motor de Máquinas de Estado Finitas (FSM) con efectos secundarios
    ├── subscription-scope.ts        # Gestor determinista de ciclo de vida y limpieza automática
    ├── memory-auditor.ts            # Telemetría de desarrollo con WeakRef / FinalizationRegistry
    └── __tests__/
        ├── reactive-bus.spec.ts     # Pruebas unitarias de despacho, selectores y aislamiento
        ├── fsm-machine.spec.ts      # Pruebas de transiciones válidas e imposibles
        └── memory-leaks.stress.ts   # Prueba de estrés de 10,000 ciclos de montaje/desmontaje
```

---

## 3. Contratos y Tipos Fundamentales (`types.ts`)

Todo intercambio de información dentro de un componente sigue una estructura inmutable y auditable. El campo `meta` permite que el motor cinemático (`@sdk/core-kinematics`) decida qué perfil físico aplicar sin contaminar el payload de negocio.

```typescript
export type KinematicProfile = 'snappy' | 'fluid' | 'spatial' | 'elastic' | 'instant';

export interface EventMeta {
  /** Indica si la acción fue disparada directamente por interacción humana (puntero/teclado) */
  readonly isUserInitiated: boolean;
  /** Sugerencia cinemática para el motor de físicas acoplado */
  readonly kinematicProfile?: KinematicProfile;
  /** Coordenadas de origen en pantalla para transiciones espaciales o ondas de luz */
  readonly origin?: Readonly<{ x: number; y: number }>;
}

export interface DomainEvent<TType extends string = string, TPayload = void> {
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

export type EventMiddleware<TState, TEvent extends DomainEvent> = (
  event: TEvent,
  currentState: Readonly<TState>,
  nextState: Readonly<TState>
) => void;
```

---

## 4. Implementación del Bus Reactivo (`reactive-bus.ts`)

El `ReactiveBus` implementa:
* **Protección contra despachos reentrantes**: Si un listener dispara un nuevo evento sincrónicamente durante una notificación, este se encola y se procesa secuencialmente tras finalizar el ciclo actual, evitando estados inconsistentes.
* **Congelamiento en modo desarrollo (`Object.freeze`)**: Garantiza que ningún subcomponente mute directamente el objeto de estado devuelto por `getSnapshot()`.
* **Desactivación permanente tras `dispose()`**: Una vez destruido el bus, cualquier intento de suscripción o despacho es ignorado de forma segura y limpia todas las referencias internas para facilitar la recolección de basura (GC).

```typescript
import {
  DomainEvent,
  EqualityFn,
  EventMiddleware,
  Selector,
  StateListener,
  Unsubscribe,
} from './types';
import { MemoryAuditor } from './memory-auditor';

interface SubscriberEntry<TState, TSlice> {
  readonly id: symbol;
  readonly selector: Selector<TState, TSlice>;
  readonly listener: StateListener<TSlice>;
  readonly equalityFn: EqualityFn<TSlice>;
  lastSlice: TSlice;
}

export interface ReactiveBusOptions<TState, TEvent extends DomainEvent> {
  readonly name: string;
  readonly initialState: TState;
  readonly reducer: (state: Readonly<TState>, event: TEvent) => TState;
  readonly middlewares?: ReadonlyArray<EventMiddleware<TState, TEvent>>;
  readonly devMode?: boolean;
}

export class ReactiveBus<TState extends object, TEvent extends DomainEvent> {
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
    this.busId = `${options.name}_${crypto.randomUUID().slice(0, 8)}`;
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
      while (this.eventQueue.length > 0) {
        const currentEvent = this.eventQueue.shift()!;
        this.processSingleEvent(currentEvent);
      }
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

    // Iteramos sobre una instantánea de las entradas para tolerar desuscripciones durante la notificación
    const entries = Array.from(this.subscribers.values());
    for (const entry of entries) {
      if (!this.subscribers.has(entry.id)) continue;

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
      MemoryAuditor.markDisposed(this.busId);
    }
  }
}
```

---

## 5. Motor de Máquinas de Estado Finitas (`fsm-machine.ts`)

Para evitar que los componentes entren en estados inválidos o contradictorios, `@sdk/core-bus` provee un constructor declarativo de Máquinas de Estado Finitas (FSM) que se compila directamente en un `reducer` compatible con `ReactiveBus`.

### Ejemplo de Contrato FSM para un Componente Overlay (`Dialog` / `Popover` / `Sheet`)

```typescript
import { DomainEvent } from './types';

export type TransitionTable<
  TStatus extends string,
  TContext extends object,
  TEvent extends DomainEvent
> = {
  [S in TStatus]: {
    [E in TEvent['type']]?: (
      context: Readonly<TContext>,
      event: Extract<TEvent, { type: E }>
    ) => {
      readonly status: TStatus;
      readonly context?: Partial<TContext>;
    };
  };
};

export interface FsmState<TStatus extends string, TContext extends object> {
  readonly status: TStatus;
  readonly context: TContext;
}

export function createFsmReducer<
  TStatus extends string,
  TContext extends object,
  TEvent extends DomainEvent
>(table: TransitionTable<TStatus, TContext, TEvent>) {
  return (
    state: Readonly<FsmState<TStatus, TContext>>,
    event: TEvent
  ): FsmState<TStatus, TContext> => {
    const stateTransitions = table[state.status];
    if (!stateTransitions) return state;

    const handler = stateTransitions[event.type as TEvent['type']];
    if (!handler) {
      // Transición no permitida en el estado actual: se ignora de forma determinista
      return state;
    }

    const result = handler(state.context, event as Extract<TEvent, { type: typeof event.type }>);

    if (result.status === state.status && !result.context) {
      return state;
    }

    return {
      status: result.status,
      context: result.context ? { ...state.context, ...result.context } : state.context,
    };
  };
}
```

### Tabla de Transiciones Determinista (Garantía de Cero Estados Imposibles)

| Estado Actual (`status`) | Evento Recibido | Estado Siguiente | Acción / Efecto Asociado |
| :--- | :--- | :--- | :--- |
| **`closed`** | `OPEN_REQUESTED` | `opening` | Guarda `triggerId` y `pointerOrigin`; dispara física de entrada. |
| **`closed`** | `CLOSE_REQUESTED` | *(ignorado)* | No-op; evita disparar cierres redundantes o restaurar foco erróneamente. |
| **`opening`** | `OPEN_ANIMATION_COMPLETED` | `open` | Consolida capa $Z$ y activa `FocusTrap` definitivo. |
| **`opening`** | `CLOSE_REQUESTED` | `closing` | **Interrupción en vuelo**: conserva velocidad $v(t)$ e invierte trayectoria. |
| **`open`** | `CLOSE_REQUESTED` | `closing` | Libera `FocusTrap` y dispara física de salida hacia `triggerId`. |
| **`closing`** | `CLOSE_ANIMATION_COMPLETED` | `closed` | Limpia `pointerOrigin`, desmonta nodo del portal y restaura foco. |
| **`closing`** | `OPEN_REQUESTED` | `opening` | **Reapertura instantánea**: revierte cierre sin desmontar el DOM/Compose node. |

---

## 6. Ámbitos de Suscripción y Prevención de Fugas (`subscription-scope.ts`)

Cuando un subcomponente (por ejemplo, un `TabTrigger` o un `MenuItem`) se monta, crea un `SubscriptionScope`. Todas sus suscripciones al bus, temporizadores (`setTimeout`), observadores (`ResizeObserver`) o listeners de hardware se registran en dicho ámbito. Al desmontarse el subcomponente, una única llamada a `scope.dispose()` libera absolutamente todos los recursos en orden inverso (LIFO).

```typescript
import { Unsubscribe } from './types';

export class SubscriptionScope {
  private readonly cleanups: Unsubscribe[] = [];
  private isDisposed = false;

  public get disposed(): boolean {
    return this.isDisposed;
  }

  /** Registra una función de limpieza o suscripción dentro del ámbito */
  public add(cleanup: Unsubscribe): Unsubscribe {
    if (this.isDisposed) {
      cleanup();
      return () => {};
    }

    this.cleanups.push(cleanup);

    return () => {
      const idx = this.cleanups.indexOf(cleanup);
      if (idx !== -1) {
        this.cleanups.splice(idx, 1);
        cleanup();
      }
    };
  }

  /** Vincula un AbortSignal nativo (ideal para Web Components / DOM listeners) */
  public bindAbortSignal(signal: AbortSignal): void {
    if (signal.aborted) {
      this.dispose();
      return;
    }
    const onAbort = () => this.dispose();
    signal.addEventListener('abort', onAbort, { once: true });
    this.add(() => signal.removeEventListener('abort', onAbort));
  }

  /** Libera todos los recursos registrados en orden inverso (LIFO) */
  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    while (this.cleanups.length > 0) {
      const cleanup = this.cleanups.pop()!;
      try {
        cleanup();
      } catch (err) {
        console.error('[SubscriptionScope] Error durante la limpieza de recurso:', err);
      }
    }
  }
}
```

---

## 7. Auditor de Memoria en Tiempo de Ejecución (`memory-auditor.ts`)

Para detectar fugas de memoria durante el desarrollo de aplicaciones SPA o pantallas complejas, `MemoryAuditor` utiliza `WeakRef` y `FinalizationRegistry` (estándar ES2021) para verificar si una instancia de `ReactiveBus` es recolectada por el Garbage Collector sin haber llamado previamente a `dispose()`.

```typescript
import type { ReactiveBus } from './reactive-bus';

interface AuditRecord {
  readonly busId: string;
  readonly createdAt: number;
  disposed: boolean;
}

export class MemoryAuditor {
  private static readonly records = new Map<string, AuditRecord>();

  private static readonly registry =
    typeof FinalizationRegistry !== 'undefined'
      ? new FinalizationRegistry<string>((busId) => {
          const record = MemoryAuditor.records.get(busId);
          if (record && !record.disposed) {
            console.error(
              `[MemoryAuditor] FUGA DETECTADA: El bus '${busId}' fue recolectado por el GC sin invocar .dispose(). Verifica el ciclo de vida del componente padre.`
            );
          }
          MemoryAuditor.records.delete(busId);
        })
      : null;

  public static registerBus(bus: ReactiveBus<any, any>): void {
    const record: AuditRecord = {
      busId: bus.busId,
      createdAt: performance.now(),
      disposed: false,
    };
    this.records.set(bus.busId, record);
    this.registry?.register(bus, bus.busId, bus);
  }

  public static markDisposed(busId: string): void {
    const record = this.records.get(busId);
    if (record) {
      record.disposed = true;
      this.records.delete(busId);
    }
  }

  public static getActiveBusCount(): number {
    return this.records.size;
  }
}
```

---

## 8. Adaptadores de Plataforma (Contratos Puente)

### 8.1 Puente Web (`useBusSelector` para React 18/19 Concurrent Mode)

```typescript
import { useSyncExternalStore, useCallback } from 'react';
import { ReactiveBus, Selector, EqualityFn, DomainEvent } from '@sdk/core-bus';

export function useBusSelector<TState extends object, TEvent extends DomainEvent, TSlice>(
  bus: ReactiveBus<TState, TEvent>,
  selector: Selector<TState, TSlice>,
  equalityFn: EqualityFn<TSlice> = Object.is
): TSlice {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      return bus.select(selector, () => onStoreChange(), equalityFn);
    },
    [bus, selector, equalityFn]
  );

  const getSnapshot = useCallback(() => selector(bus.getSnapshot()), [bus, selector]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
```

### 8.2 Puente Android (`collectBusSlice` en Jetpack Compose)

```kotlin
package com.sdk.designsystem.android.bus

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.StateFlow

@Composable
fun <TState, TSlice> StateFlow<TState>.collectBusSlice(
    selector: (TState) -> TSlice
): State<TSlice> {
    val sliceState = remember(this) { mutableStateOf(selector(value)) }

    DisposableEffect(this) {
        // Suscripción vinculada estrictamente al ciclo de vida de la composición
        val job = kotlinx.coroutines.MainScope().launch {
            collect { fullState ->
                val nextSlice = selector(fullState)
                if (sliceState.value != nextSlice) {
                    sliceState.value = nextSlice
                }
            }
        }
        onDispose {
            job.cancel()
        }
    }

    return sliceState
}
```

---

## 9. Criterios de Verificación y Pruebas de Estrés (Definition of Done)

Para dar por completada y validada la **Fase 2**, el paquete `@sdk/core-bus` debe superar las siguientes pruebas automatizadas en CI:

1. **Test de Aislamiento de Selectores**: Despachar 1,000 eventos que mutan `state.hoveredId` mientras un suscriptor escucha exclusivamente `state.selectedId`; el listener de `selectedId` debe ejecutarse **0 veces**.
2. **Test de Reentrancia**: Un listener que despacha un evento secundario durante la notificación debe mantener el orden FIFO exacto sin corromper la pila de llamadas ni emitir estados intermedios inconsistentes.
3. **Test de Estrés de Memoria (10,000 Ciclos)**: Instanciar 10,000 buses con 25 suscriptores cada uno (250,000 suscripciones totales), despachar eventos y ejecutar `scope.dispose()` + `bus.dispose()`. Al finalizar, `bus.activeSubscriberCount === 0` y `MemoryAuditor.getActiveBusCount() === 0`.