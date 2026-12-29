<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos y Plan de Desarrollo — `@lexsank/core-worker`

**Proyecto:** `LEXSANK_SDK`  
**Paquete:** `@lexsank/core-worker` (`packages/level-1/core-worker`)  
**Capa:** Nivel 1 — Dominio Puro  
**Fecha:** 2026-12-29  
**Versión objetivo:** `0.2.x` / `0.3.0`  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

---

## 1. Resumen Ejecutivo

`@lexsank/core-worker` define el núcleo puro de **aislamiento de computación, ejecución de tareas en entornos seguros, gestión acotada de recursos y monitoreo de ciclo de vida** para `LEXSANK_SDK`.

Como paquete de **Nivel 1**, no instancia `worker_threads`, `child_process`, Web Workers del navegador ni módulos nativos del sistema operativo. En su lugar, especifica los contratos, invariantes de seguridad, máquinas de estado, políticas de cuotas y puertos de ejecución (`WorkerRuntimeAdapter`) que los adaptadores de **Nivel 2** implementan según la plataforma destino (Node.js, Web/PWA, Edge, Android/WebView).

### Objetivos Principales
- **Aislamiento de computación:** encapsular tareas en unidades lógicas acotadas con entradas/salidas canónicas, sin estado compartido mutable entre inquilinos (`tenantId`).
- **Ejecución segura:** validar contratos, límites de payload, permisos declarativos y cancelación cooperativa (`AbortSignal`) antes, durante y después de cada ejecución.
- **Gestión de recursos:** aplicar presupuestos explícitos de concurrencia, cola, memoria lógica, tamaño de mensaje y tiempo de ejecución (`timeoutMs`).
- **Monitoreo de ciclo de vida:** gobernar estados deterministas (`IDLE → INITIALIZING → READY → RUNNING → DRAINING → TERMINATED | FAILED`) y emitir eventos `EventEnvelope` auditables y redactados.

---

## 2. Límites de Capa y Reglas Inviolables

```mermaid
flowchart TD
  L2["Nivel 2 — Adaptadores (packages/adapters/*)\nworker-node | worker-web | app-shell"]
  L1["Nivel 1 — Dominio Puro\n@lexsank/core-worker (SIN acoplamiento a hermanos L1)"]
  L0["Nivel 0 — Núcleo Fundacional\ncore-kernel | core-time | core-canonical | core-resilience | core-patterns"]

  L2 --> L1
  L2 --> L0
  L1 --> L0
```

### 2.1. Dependencias Permitidas (solo Nivel 0)
| Paquete Nivel 0 | Uso en `@lexsank/core-worker` |
| :--- | :--- |
| `@lexsank/core-kernel` | `Result<T, E>`, `ok`, `err`, `ExecutionContext`, `KernelError`, `createEventEnvelope`. |
| `@lexsank/core-time` | `ClockProvider`, `MonotonicTelemetryClock`, `createIdGenerator`. |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals`, `redactObject` (prevención de ciclos, prototipos y fuga PII). |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `SlidingWindowRateLimiter`. |
| `@lexsank/core-patterns` | `PatternIndex<T>` para enrutamiento seguro de tipos de tarea (`taskType`) sin expresiones regulares vulnerables (anti-ReDoS). |

### 2.2. Prohibiciones Estrictas
- **Cero dependencias externas** (`dependencies: {}` fuera de `@lexsank/core-*` de Nivel 0).
- **Cero módulos nativos o APIs de plataforma:** prohibido importar `node:worker_threads`, `node:child_process`, `node:fs`, `node:os`, `node:vm`, `eval`, `new Function` o instanciar `globalThis.Worker` directamente.
- **Cero acoplamiento cruzado entre paquetes hermanos de Nivel 1:** no importar `core-telemetry`, `core-audit`, `core-auth`, `core-rbac`, etc. La integración se realiza en Nivel 2 mediante puertos o eventos.
- **Cero llamadas temporales directas:** prohibido `Date.now()`, `new Date()` o `performance.now()` fuera de `ClockProvider` / `MonotonicTelemetryClock`.
- **Cero `JSON.stringify` directo:** usar exclusivamente `canonicalJson` para serialización determinista y hashing de payloads.
- **Cero `any` y cero excepciones no controladas:** todas las operaciones públicas devuelven `Result<T, WorkerError>`.

---

## 3. Contratos Públicos (TypeScript Estricto)

Diseñado bajo `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true` y `composite: true`.

### 3.1. Errores Tipados (`WorkerError`)
```typescript
import { KernelError } from "@lexsank/core-kernel";

export type WorkerErrorCode =
  | "WORKER_INVALID_SPEC"
  | "WORKER_STATE_INVALID"
  | "WORKER_QUEUE_FULL"
  | "WORKER_CONCURRENCY_LIMIT"
  | "WORKER_PAYLOAD_TOO_LARGE"
  | "WORKER_TIMEOUT"
  | "WORKER_ABORTED"
  | "WORKER_RATE_LIMITED"
  | "WORKER_CAPABILITY_DENIED"
  | "WORKER_EXECUTION_FAILED"
  | "WORKER_ADAPTER_FAILED"
  | "WORKER_TERMINATED";

export class WorkerError extends KernelError {
  public readonly workerCode: WorkerErrorCode;
  public readonly causeDetail: unknown;

  public constructor(
    code: WorkerErrorCode,
    message: string,
    statusCode = 500,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details } : {}),
    });
    this.name = "WorkerError";
    this.workerCode = code;
    this.causeDetail = cause;
  }
}
```

### 3.2. Política de Recursos y Aislamiento (`ResourceBudget`)
```typescript
export interface ResourceBudget {
  /** Máximo de tareas concurrentes activas en el worker/pool. */
  readonly maxConcurrency: number;
  /** Capacidad máxima de la cola de espera (contrapresión dura). */
  readonly maxQueueSize: number;
  /** Tamaño máximo serializado de entrada en bytes UTF-8. */
  readonly maxInputBytes: number;
  /** Tamaño máximo serializado de salida en bytes UTF-8. */
  readonly maxOutputBytes: number;
  /** Tiempo máximo por ejecución en milisegundos. */
  readonly timeoutMs: number;
  /** Límite máximo de memoria lógica declarada para el entorno Nivel 2 (opcional). */
  readonly maxMemoryBytes?: number;
  /** Máximo de reintentos permitidos para fallos transitorios. */
  readonly maxRetries: number;
}

export interface IsolationPolicy {
  /** Permite o bloquea acceso de red desde el adaptador de Nivel 2. */
  readonly allowNetwork: boolean;
  /** Permite o bloquea acceso a sistema de archivos desde el adaptador de Nivel 2. */
  readonly allowFileSystem: boolean;
  /** Lista explícita de nombres de capacidad autorizados para la tarea. */
  readonly allowedCapabilities: readonly string[];
  /** Si es true, exige que el entorno se destruya tras una única tarea (efímero). */
  readonly singleUse: boolean;
}
```

### 3.3. Definición de Tarea y Resultado
```typescript
import { ExecutionContext, Result } from "@lexsank/core-kernel";

export interface WorkerTaskEnvelope<TInput = unknown> {
  readonly taskId: string;
  readonly taskType: string;
  readonly idempotencyKey?: string;
  readonly payload: TInput;
  readonly context: ExecutionContext;
  readonly budgetOverrides?: Partial<Pick<ResourceBudget, "timeoutMs" | "maxInputBytes" | "maxOutputBytes">>;
  readonly submittedAtMs: number;
}

export interface WorkerExecutionMetrics {
  readonly queueWaitMs: number;
  readonly executionMs: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly attempt: number;
}

export interface WorkerTaskResult<TOutput = unknown> {
  readonly taskId: string;
  readonly taskType: string;
  readonly output: TOutput;
  readonly metrics: WorkerExecutionMetrics;
  readonly finishedAtMs: number;
}
```

### 3.4. Ciclo de Vida y Monitoreo
```typescript
export type WorkerState =
  | "IDLE"
  | "INITIALIZING"
  | "READY"
  | "RUNNING"
  | "DRAINING"
  | "TERMINATED"
  | "FAILED";

export interface WorkerHealthSnapshot {
  readonly workerId: string;
  readonly state: WorkerState;
  readonly activeTasks: number;
  readonly queuedTasks: number;
  readonly completedTasks: number;
  readonly failedTasks: number;
  readonly timedOutTasks: number;
  readonly lastTransitionAtMs: number;
  readonly lastHeartbeatAtMs: number;
}

export interface WorkerEventSink {
  emit(eventType: string, payload: Record<string, unknown>, context: ExecutionContext): void;
}
```

### 3.5. Puerto de Ejecución para Nivel 2 (`WorkerRuntimeAdapter`)
```typescript
export interface WorkerRuntimeAdapter {
  readonly runtimeId: string;
  initialize(policy: IsolationPolicy, budget: ResourceBudget, signal?: AbortSignal): Promise<Result<void, WorkerError>>;
  execute<TInput, TOutput>(
    task: WorkerTaskEnvelope<TInput>,
    policy: IsolationPolicy,
    effectiveBudget: ResourceBudget,
    signal: AbortSignal
  ): Promise<Result<TOutput, WorkerError>>;
  heartbeat(signal?: AbortSignal): Promise<Result<{ readonly ok: boolean }, WorkerError>>;
  terminate(reason: string): Promise<Result<void, WorkerError>>;
}
```

---

## 4. Arquitectura Interna y Componentes de Nivel 1

Estructura sugerida del paquete `packages/level-1/core-worker/`:
- `src/errors.ts` — `WorkerError` y códigos de error exhaustivos.
- `src/contracts.ts` — tipos de tareas, políticas, presupuestos, métricas y puerto `WorkerRuntimeAdapter`.
- `src/lifecycle.ts` — `WorkerLifecycleMachine` con transiciones válidas estrictas y registro de salud (`WorkerHealthSnapshot`).
- `src/policy.ts` — validación de `ResourceBudget`, `IsolationPolicy`, medición exacta UTF-8 vía `TextEncoder` y verificación de capacidades permitidas.
- `src/supervisor.ts` — `WorkerSupervisor`: coordina admisión, contrapresión, idempotencia, rate limiting, cancelación cooperativa (`AbortController` + timeout), reintentos con `computeBackoffMs` / `abortableSleep` y emisión de `EventEnvelope`.
- `src/index.ts` — exportaciones públicas estrictas.

### 4.1. Máquina de Estados de Ciclo de Vida
| Estado Actual | Transiciones Permitidas |
| :--- | :--- |
| `IDLE` | `INITIALIZING`, `TERMINATED` |
| `INITIALIZING` | `READY`, `FAILED`, `TERMINATED` |
| `READY` | `RUNNING`, `DRAINING`, `FAILED`, `TERMINATED` |
| `RUNNING` | `READY`, `DRAINING`, `FAILED`, `TERMINATED` |
| `DRAINING` | `TERMINATED`, `FAILED` |
| `FAILED` | `TERMINATED`, `INITIALIZING` (solo reinicio explícito controlado) |
| `TERMINATED` | *(estado terminal)* |

---

## 5. Seguridad, Aislamiento y Gestión de Recursos

1. **Validación previa al despacho (Fail-Closed):**
   - Rechazar tareas si `context.signal?.aborted` es verdadero.
   - Rechazar tareas si `taskType` no está registrado en `PatternIndex`.
   - Serializar la entrada con `canonicalJson` (bloquea ciclos, funciones y contaminación de prototipo `__proto__` / `constructor` / `prototype`) y verificar `inputBytes <= effectiveBudget.maxInputBytes`.
2. **Privacidad y trazabilidad por defecto:**
   - Redactar todo `payload` de error, evento o telemetría mediante `redactObject` antes de enviarlo a `WorkerEventSink`.
3. **Aislamiento multi-tenant:**
   - La clave de idempotencia siempre se prefija con `tenantId` (`${tenantId}:${taskType}:${idempotencyKey}`) para evitar colisiones o fugas entre inquilinos.
4. **Control de timeouts y fuga de temporizadores:**
   - Combinar la señal del llamador (`context.signal`) con un `AbortController` interno temporalizado; limpiar siempre temporizadores en bloque `finally`.
5. **Contrapresión acotada:**
   - Si `queuedTasks >= budget.maxQueueSize`, devolver inmediatamente `err(new WorkerError("WORKER_QUEUE_FULL", ..., 429))`.
   - No permitir crecimiento ilimitado de colas, mapas de idempotencia ni buffers de eventos.

---

## 6. Plan de Desarrollo por Fases

| Fase | Alcance | Entregables | Criterio de Aceptación |
| :--- | :--- | :--- | :--- |
| **Fase 1 — Contratos y Errores** | Esquema de tipos, `WorkerError`, `ResourceBudget`, `IsolationPolicy`, `WorkerRuntimeAdapter`. | `package.json`, `tsconfig.json`, `src/errors.ts`, `src/contracts.ts`. | `tsc -b` limpio, 0 dependencias externas, 0 `any`. |
| **Fase 2 — Ciclo de Vida y Políticas** | `WorkerLifecycleMachine`, validadores de presupuesto/capacidades y medición de tamaño UTF-8. | `src/lifecycle.ts`, `src/policy.ts`. | 100% de transiciones válidas/inválidas verificadas en pruebas unitarias. |
| **Fase 3 — Supervisor de Ejecución** | `WorkerSupervisor` con cola acotada, concurrencia, timeouts, cancelación, idempotencia y `EventEnvelope`. | `src/supervisor.ts`, `src/index.ts`. | Pruebas de flujo E2E con adaptador simulado en memoria (sin I/O real). |
| **Fase 4 — Pruebas Adversariales y Caos** | Saturación de cola, payloads corruptos/cíclicos, intento de `__proto__`, saltos atrás de reloj, cancelaciones en cascada y timeouts forzados. | `tests/core-worker.verify.mjs`. | 0 fugas de temporizadores, 0 excepciones no controladas, redacción PII comprobada. |
| **Fase 5 — Adaptadores de Nivel 2** | Implementación fuera de Nivel 1: `worker-node` (`worker_threads`) y `worker-web` (Web Workers / PWA). | `packages/adapters/worker-*`. | Cumplimiento íntegro de `WorkerRuntimeAdapter` y auditoría `npm run audit:arch`. |

---

## 7. Checklist de Auditoría y Pureza Arquitectónica

- [ ] Compilación incremental `tsc -b` sin errores (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `composite`).
- [ ] Auditoría `npm run audit:arch` con `0` incidencias.
- [ ] `0` dependencias externas y `0` importaciones de módulos nativos.
- [ ] `0` acoplamientos cruzados con paquetes hermanos de Nivel 1.
- [ ] `0` llamadas a `Date.now()`, `new Date()` o `JSON.stringify`.
- [ ] `0` usos de `any`, `eval` o `new Function`.
- [ ] Redacción PII verificada en todos los eventos `EventEnvelope` emitidos.
- [ ] Limpieza determinista de temporizadores y `AbortSignal` en rutas de éxito, error y cancelación.
