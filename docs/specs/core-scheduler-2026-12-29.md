<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos y Plan de Desarrollo — `@lexsank/core-scheduler`

**Paquete:** `@lexsank/core-scheduler`  
**Ruta objetivo:** `packages/level-1/core-scheduler/`  
**Capa:** Nivel 1 — Dominio Puro  
**Versión objetivo:** `0.2.0` (compatible con `LEXSANK_SDK v0.2.0`)  
**Fecha:** 2026-12-29  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  

---

## 1. Resumen Ejecutivo

`@lexsank/core-scheduler` es un paquete puro de **Nivel 1** diseñado para proveer:

1. **Programación de tareas** diferidas y recurrentes con determinismo temporal absoluto.
2. **Reintentos programados** cancelables con retroceso exponencial (*exponential backoff*) y *jitter* determinista o acotado.
3. **Colas de ejecución determinista** con ordenamiento estable por prioridad, instante programado (`runAtMs`) y secuencia monotónica (`sequence`), evitando *starvation* y condiciones de carrera.
4. **Persistencia de estados mediante puertos puros** (sin acoplamiento a SQLite, PostgreSQL, MySQL, Redis, sistema de archivos ni temporizadores globales de runtime).

El paquete opera **sin dependencias externas ni módulos nativos**, utilizando exclusivamente ECMAScript 2022+, APIs estándar web (`AbortSignal`) y primitivas fundacionales de **Nivel 0** (`@lexsank/core-*`).

---

## 2. Arquitectura por Capas y Límites

```mermaid
flowchart TD
  L2["Nivel 2 — Adaptadores (packages/adapters/*)\npersistence (SQLite/Postgres/MySQL) | app-shell | worker-runtime"]
  L1["Nivel 1 — @lexsank/core-scheduler\n(Cola determinista | Máquina de estados | Planificador de reintentos | Puerto JobStorePort)"]
  L0["Nivel 0 — Núcleo Fundacional (0 deps externas)\ncore-canonical | core-time | core-kernel | core-crypto | core-patterns | core-resilience"]

  L2 --> L1
  L2 --> L0
  L1 --> L0
```

### 2.1. Dependencias Permitidas (Exclusivamente Nivel 0)

| Paquete de Nivel 0 | Uso dentro de `@lexsank/core-scheduler` |
| :--- | :--- |
| `@lexsank/core-kernel` | `Result<T, E>`, `ok`, `err`, `ExecutionContext`, `KernelError`, `createEventEnvelope`. |
| `@lexsank/core-time` | `ClockProvider`, `MonotonicTelemetryClock`, `BoundedHlcClock`, `createIdGenerator`. |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals`, `redactObject` para serialización determinista de payloads y privacidad por defecto. |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `SlidingWindowRateLimiter`. |
| `@lexsank/core-patterns` | `matchesPattern` y `PatternIndex<T>` para enrutamiento de handlers por nombre/tópico de tarea. |
| `@lexsank/core-crypto` | `digestHex` para huellas SHA-256 de deduplicación/idempotencia cuando aplique. |

### 2.2. Límites Estrictos de Capa (Verificados por `audit-governance.mjs`)

- **Prohibido** importar dependencias externas o módulos nativos de Node.js (`node:fs`, `node:crypto`, `node:timers`, etc.).
- **Prohibido** importar paquetes hermanos de Nivel 1 (`core-auth`, `core-rbac`, `core-notifications`, `core-telemetry`, etc.). La integración transversal ocurre únicamente en **Nivel 2** (`@lexsank/app-shell` o adaptadores).
- **Prohibido** importar adaptadores (`@lexsank/adapter-*`).
- **Prohibido** usar el tipo `any` o aserciones `as any`.
- **Prohibido** invocar `Date.now()` o `new Date()` directamente; todo tiempo proviene de `ClockProvider`.
- **Prohibido** invocar `JSON.stringify()` directamente; usar `canonicalJson()` de `@lexsank/core-canonical`.
- **Prohibido** lanzar excepciones no controladas en operaciones de dominio; retornar siempre `Result<T, SchedulerError>`.
- **Obligatorio** módulo ESM (`"type": "module"`), TypeScript estricto (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `composite: true`) y cabecera de autoría LexSank en cada archivo `.ts`.

---

## 3. Máquina de Estados y Semántica de Ejecución

```mermaid
stateDiagram-v2
  [*] --> pending : schedule()
  pending --> queued : enqueueDue(nowMs)
  queued --> running : claimNext(workerId, leaseMs)
  running --> succeeded : complete()
  running --> retry_scheduled : fail(retryable=true, attempts < maxAttempts)
  retry_scheduled --> queued : enqueueDue(nowMs)
  running --> dead_letter : fail(retryable=false o attempts >= maxAttempts)
  pending --> cancelled : cancel()
  queued --> cancelled : cancel()
  retry_scheduled --> cancelled : cancel()
  running --> cancelled : cancel() + AbortSignal
```

### 3.1. Ordenamiento Determinista de la Cola

Cada entrada en la cola se ordena de forma estricta y determinista mediante la tupla:

1. `priority` (descendente: mayor prioridad primero; p. ej. `0..100`).
2. `runAtMs` (ascendente: vencimiento más temprano primero).
3. `sequence` (ascendente: entero monotónico asignado al encolar, desempate FIFO estable).
4. `jobId` (ascendente lexicográfico, desempate final determinista).

### 3.2. Idempotencia y Control de *Lease*

- Cada tarea puede declarar una `idempotencyKey` opcional; el scheduler calcula/valida colisiones dentro del mismo `tenantId` antes de insertar.
- Durante `claimNext`, se asigna `leaseOwner` y `leaseExpiresAtMs = nowMs + leaseDurationMs`.
- Si un worker falla o pierde conectividad y `nowMs >= leaseExpiresAtMs`, la tarea es elegible para recuperación segura (*reclaim*) hacia `retry_scheduled` o `queued`, incrementando `attempt`.

---

## 4. Contratos TypeScript Principales

```typescript
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { ExecutionContext, KernelError, Result } from "@lexsank/core-kernel";
import { ClockProvider } from "@lexsank/core-time";

export type JobStatus =
  | "pending"
  | "queued"
  | "running"
  | "retry_scheduled"
  | "succeeded"
  | "dead_letter"
  | "cancelled";

export type SchedulerErrorCode =
  | "INVALID_JOB_INPUT"
  | "DUPLICATE_IDEMPOTENCY_KEY"
  | "JOB_NOT_FOUND"
  | "INVALID_STATE_TRANSITION"
  | "QUEUE_CAPACITY_EXCEEDED"
  | "LEASE_CONFLICT"
  | "HANDLER_NOT_FOUND"
  | "EXECUTION_ABORTED"
  | "PERSISTENCE_FAILURE";

export class SchedulerError extends KernelError {
  public readonly causeDetail?: unknown;

  public constructor(
    code: SchedulerErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details } : {}),
    });
    this.name = "SchedulerError";
    this.causeDetail = cause;
  }
}

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly backoffFactor: number;
  readonly jitterRatio?: number;
}

export interface JobDefinition<TPayload = unknown> {
  readonly topic: string;
  readonly payload: TPayload;
  readonly priority?: number;
  readonly runAtMs?: number;
  readonly idempotencyKey?: string;
  readonly retryPolicy?: RetryPolicy;
  readonly maxLeaseMs?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ScheduledJobRecord {
  readonly jobId: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly topic: string;
  readonly payloadCanonicalJson: string;
  readonly status: JobStatus;
  readonly priority: number;
  readonly sequence: number;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly runAtMs: number;
  readonly leaseOwner?: string;
  readonly leaseExpiresAtMs?: number;
  readonly idempotencyKey?: string;
  readonly lastErrorCode?: string;
  readonly lastErrorMessage?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface JobExecutionOutcome {
  readonly retryable?: boolean;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface JobHandler {
  execute(
    job: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<void, SchedulerError>>;
}

export interface JobStorePort {
  saveNew(
    record: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>>;
  findById(
    jobId: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>>;
  findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>>;
  listDue(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>>;
  compareAndSwap(
    expectedStatus: JobStatus,
    next: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>>;
  listExpiredLeases(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>>;
}

export interface SchedulerOptions {
  readonly clock: ClockProvider;
  readonly store: JobStorePort;
  readonly maxQueueSize: number;
  readonly defaultRetryPolicy: RetryPolicy;
  readonly defaultLeaseMs: number;
  readonly workerId: string;
}

export interface SchedulerSnapshot {
  readonly pendingCount: number;
  readonly queuedCount: number;
  readonly runningCount: number;
  readonly retryScheduledCount: number;
  readonly deadLetterCount: number;
  readonly lastTickAtMs: number;
}
```

---

## 5. Estructura de Archivos del Paquete

```text
packages/level-1/core-scheduler/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts                      # Exports públicos del dominio
    ├── errors.ts                     # SchedulerError y códigos tipados
    ├── contracts.ts                  # Tipos de jobs, políticas, puertos e invariantes
    ├── state-machine.ts              # Transiciones puras y validación de estados
    ├── deterministic-queue.ts        # Cola ordenada por (priority, runAtMs, sequence, jobId)
    ├── retry-planner.ts              # Cálculo determinista de reintentos sobre core-resilience
    ├── in-memory-job-store.ts        # Implementación acotada en memoria de JobStorePort (tests/offline)
    └── deterministic-scheduler.ts    # Orquestador tick()/schedule()/claimNext()/cancel()/recoverExpiredLeases()
```

---

## 6. Plan de Desarrollo

### Fase 1 — Andamiaje y Contratos Base
- Crear `package.json` (`"type": "module"`, solo dependencias `@lexsank/core-*` de Nivel 0) y `tsconfig.json` con `composite: true`.
- Implementar `errors.ts`, `contracts.ts` y `state-machine.ts` con tabla estricta de transiciones válidas.
- Registrar `packages/level-1/core-scheduler` en `audit-governance.mjs` y en el `tsconfig.json` raíz.

### Fase 2 — Cola Determinista y Planificador de Reintentos
- Implementar `deterministic-queue.ts` con inserción/extracción acotada por `maxQueueSize` y desempate estable.
- Implementar `retry-planner.ts` reutilizando `computeBackoffMs` de `@lexsank/core-resilience` y validación de `AbortSignal`.

### Fase 3 — Persistencia Pura (`JobStorePort`) y Orquestador
- Implementar `in-memory-job-store.ts` con `compareAndSwap`, redacción de metadatos vía `redactObject` y serialización con `canonicalJson`.
- Implementar `deterministic-scheduler.ts` con:
  - `schedule(definition, context)`
  - `tick(context)` (sin `setInterval` interno; controlado externamente por el runner o `ManualClock`)
  - `claimNext(context)` / `complete(jobId, context)` / `fail(jobId, outcome, context)`
  - `recoverExpiredLeases(context)`
  - `cancel(jobId, context)`

### Fase 4 — Pruebas de Contrato y Determinismo
- Pruebas unitarias con `ManualClock` verificando:
  - Ordenamiento determinista ante empates de `priority` y `runAtMs`.
  - Transiciones inválidas rechazadas con `INVALID_STATE_TRANSITION`.
  - Deduplicación por `idempotencyKey` por `tenantId`.
  - Reintentos programados hasta `dead_letter` al agotar `maxAttempts`.
  - Recuperación de *leases* vencidos sin duplicar ejecuciones activas.

### Fase 5 — Escenarios Adversariales, Estrés y Seguridad
- Prueba de saturación acotada (`QUEUE_CAPACITY_EXCEEDED`) sin fugas de memoria.
- Prueba de cancelación con `AbortSignal` antes y durante la ejecución.
- Prueba de redacción PII en payloads/metadatos con tokens JWT/Bearer/contraseñas.
- Ejecución de `npm run audit:arch` y `tsc -b` con **0 errores y 0 incidencias**.

### Fase 6 — Integración en Nivel 2 (Fuera de este paquete)
- Implementar adaptador SQL (`SqlJobStoreAdapter`) en `@lexsank/adapter-persistence` para SQLite, PostgreSQL y MySQL usando `PERSISTENCE_DDL` y `bindPlaceholders`.
- Conectar el bucle de ejecución real (`tick()`) en `@lexsank/app-shell` o worker de plataforma.

---

## 7. Criterios de Aceptación

1. `tsc -b` compila `packages/level-1/core-scheduler` con **0 errores** en modo estricto.
2. `audit-governance.mjs` reporta **0 violaciones** (0 dependencias externas, 0 módulos nativos, 0 acoplamientos Nivel 1, 0 `any`, 0 `Date.now()`, 0 `JSON.stringify()`).
3. Suite de pruebas funcionales y adversariales con **100% de escenarios aprobados** usando `ManualClock`.
4. Ningún handler ni estado persiste secretos en texto plano gracias a `redactObject` + `canonicalJson`.
