<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Matriz de Pruebas, Especificaciones y Pipeline de Validación — `@lexsank/core-resilience-runtime` (Nivel 1)

**Proyecto:** `LEXSANK_SDK`  
**Paquete:** `@lexsank/core-resilience-runtime` (`packages/level-1/core-resilience-runtime`)  
**Versión objetivo:** `0.2.0`  
**Fecha:** 2026-12-29 (America/Caracas)  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  
**Carpeta destino:** `lexsank_nexus`  
**Referencia base:** `Arquitectura_Contratos_Plan_core-resilience_v0.2.0.md`

---

## 1. Requisitos Transversales de Gobernanza (Nivel 1)

Toda la implementación y las suites de prueba de `@lexsank/core-resilience-runtime` deben cumplir con las siguientes reglas verificadas por `audit-governance.mjs`:

- **Encabezado obligatorio en todo archivo fuente y de prueba:**  
  `// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`
- **Empaquetado ESM y TypeScript estricto:**  
  `"type": "module"`, imports relativos con extensión `.js`, cero uso de `any`, y contratos de retorno explícito `Result<T, ResilienceError>` (`ok` / `err`) sin excepciones no controladas.
- **Contexto de ejecución (`ExecutionContext`):**  
  `tenantId`, `correlationId`, `causationId?`, `actorId?`, `signal?`, respetando `AbortSignal` y `assertActiveContext(context)`.
- **Determinismo temporal y serialización:**  
  - Tiempo inyectado mediante `ClockProvider` / `ManualClock` (prohibido `Date.now()` o `new Date()`).
  - Claves y serialización canónicas con `canonicalJson` / `canonicalEquals` (prohibido `JSON.stringify` directo en Nivel 1).
- **Observabilidad y seguridad:**  
  - Eventos sellados exclusivamente con `createEventEnvelope` y sanitizados con `redactObject`.
  - Comparaciones de tokens o secretos en tiempo constante mediante `timingSafeEqualHex` / `timingSafeEqualBytes` cuando aplique.
- **Aislamiento de capas:**  
  - Solo importaciones permitidas desde Nivel 0 (`@lexsank/core-canonical`, `@lexsank/core-time`, `@lexsank/core-kernel`, `@lexsank/core-crypto`, `@lexsank/core-patterns`, primitivas de `@lexsank/core-resilience`).
  - Prohibidas las importaciones horizontales entre paquetes hermanos de Nivel 1 y dependencias inversas hacia `@lexsank/adapter-*`.

---

## 2. Matriz de Pruebas por Subsistema

| ID | Subsistema | Escenario | Política / Contrato Validado | Resultado Esperado |
| --- | --- | --- | --- | --- |
| **CB-01** | `CircuitBreakerEngine` | Fallos hasta `failureThreshold` dentro de `rollingWindowMs` | Transición `CLOSED -> OPEN` | El disyuntor abre y rechaza llamadas posteriores con `err` |
| **CB-02** | `CircuitBreakerEngine` | Falla en `tenant-A` mientras `tenant-B` opera normal | Aislamiento por `tenantId` y `resourceKey` | `tenant-A` permanece `OPEN` sin afectar `tenant-B` (`CLOSED`) |
| **CB-03** | `CircuitBreakerEngine` | Avance de reloj `openDurationMs` con `ManualClock` | Transición `OPEN -> HALF_OPEN` | El disyuntor habilita sondas de recuperación |
| **CB-04** | `CircuitBreakerEngine` | Ráfaga concurrente en estado `HALF_OPEN` | Límite estricto `halfOpenMaxProbes` | Solo se ejecutan hasta `halfOpenMaxProbes`; el excedente recibe `err` |
| **CB-05** | `CircuitBreakerEngine` | Éxitos hasta `successThreshold` o fallo de sonda | `HALF_OPEN -> CLOSED` / `HALF_OPEN -> OPEN` | Cierra al alcanzar umbral o reabre ante fallo único |
| **CB-06** | `CircuitBreakerEngine` | Transición con metadatos sensibles en contexto | `createEventEnvelope` + `redactObject` | Evento sellado emitido sin filtrar secretos |
| **CB-07** | `CircuitBreakerEngine` | Cancelación vía `AbortSignal` en vuelo | `assertActiveContext` / manejo de cancelación | No dispara transiciones de estado corruptas |
| **FC-01** | `FlowController` | Ráfaga de tareas concurrentes por `tenantId` | `maxConcurrent` | Concurrencia activa estrictamente acotada a `maxConcurrent` |
| **FC-02** | `FlowController` | Solicitudes por encima de `maxConcurrent + maxQueueDepth` | `maxQueueDepth` | Encola hasta el límite y rechaza el excedente con `err` sin excepciones |
| **FC-03** | `FlowController` | Espera en cola superior a `queueTimeoutMs` | `queueTimeoutMs` + `ManualClock` | Expiración determinista con `err` |
| **FC-04** | `FlowController` | Cancelación por `AbortSignal` mientras espera en cola | Liberación de slot en cola | Slot liberado sin fugas de permiso |
| **FC-05** | `FlowController` | Llamada doble a `FlowPermit.release()` | Liberación idempotente | Capacidad nunca excede `maxConcurrent` |
| **FC-06** | `FlowController` | Ráfaga asimétrica entre prioridades y tenants | `fairnessStrategy` | Asignación justa acorde a la estrategia configurada |
| **BP-01** | `BackpressureController` | Carga desde `0` hasta saturación total | Presión normalizada | Valor estrictamente acotado en `[0, 1]` |
| **BP-02** | `BackpressureController` | Carga superior a `highWatermark` con `REJECT_FAST` | `REJECT_FAST` | Retorna `err(BACKPRESSURE_SATURATED)` sin lanzar excepciones |
| **BP-03** | `BackpressureController` | Desbordamiento con `DROP_OLDEST` | `DROP_OLDEST` | Descarta elementos más antiguos y conserva los más recientes |
| **BP-04** | `BackpressureController` | Desbordamiento con `DROP_NEWEST` | `DROP_NEWEST` | Conserva elementos admitidos y descarta los entrantes |
| **BP-05** | `BackpressureController` | Retención con `THROTTLE_PRODUCER` y cancelación | `THROTTLE_PRODUCER` + `AbortSignal` | Retiene de forma controlada y aborta limpiamente |
| **BP-06** | `BackpressureController` | Descenso gradual de carga entre watermarks | Histéresis `highWatermark` / `lowWatermark` | No sale de estado saturado hasta bajar `<= lowWatermark` |
| **RO-01** | `RetryOrchestrator` | Error con `isRetryable === false` | Predicado `isRetryable` | Aborta en el intento 1 sin reintentos |
| **RO-02** | `RetryOrchestrator` | Error transitorio con `isRetryable === true` | `computeBackoffMs` + `abortableSleep` | Reintentos con backoff determinista |
| **RO-03** | `RetryOrchestrator` | Agotamiento de `retryBudget` en un tenant | Presupuesto por tenant | Corta reintentos del tenant sin degradar a otros |
| **RO-04** | `RetryOrchestrator` | `AbortSignal` disparado durante `abortableSleep` | Cancelación inmediata | Cancela sin ejecutar intentos adicionales |
| **RO-05** | `RetryOrchestrator` | Reenvío de operación con misma clave de idempotencia | `InMemoryIdempotencyStore` | Evita doble ejecución y reutiliza resultado |
| **RO-06** | `RetryOrchestrator` | Tormenta de fallos (*thundering herd*) | Límite global + presupuesto | Respeta cotas globales y evita amplificación |
| **RL-01** | `RateLimiter` | Ráfaga hasta `capacity` en Token Bucket | `capacity` | Permite hasta `capacity` y rechaza exceso con `allowed: false` |
| **RL-02** | `RateLimiter` | Avance de reloj con `ManualClock.advanceMs` | `refillRatePerSec` | Recarga determinista exacta de tokens |
| **RL-03** | `RateLimiter` | Expiración fuera de `windowMs` en Sliding Window | `windowMs` | Recalcula `remaining` y `resetAtMs` con precisión |
| **RL-04** | `RateLimiter` | Solicitud con `costPerRequest > 1` | Descuento atómico de costo | Descuenta el costo exacto o rechaza sin consumo parcial |
| **RL-05** | `RateLimiter` | Claves equivalentes con distinto orden de propiedades | `canonicalJson` | Comparten el mismo bucket de limitación |
| **RL-06** | `RateLimiter` | Verificación de `retryAfterMs` | `RateLimitDecision` | `retryAfterMs >= 0` exacto si `allowed === false`; `0` si `allowed === true` |

---

## 3. Especificaciones de Casos de Prueba (TypeScript)

### 3.1 Disyuntores (`CircuitBreakerEngine`)
**Política (`readonly`):** `failureThreshold`, `successThreshold`, `rollingWindowMs`, `openDurationMs`, `halfOpenMaxProbes`.  
**Estados:** `CLOSED`, `OPEN`, `HALF_OPEN` aislados por `tenantId` y `resourceKey`.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
import assert from "node:assert/strict";
import { ManualClock } from "@lexsank/core-time";

// CB-01: Transición CLOSED -> OPEN al alcanzar failureThreshold dentro de rollingWindowMs
// CB-02: Aislamiento por tenantId y resourceKey (tenant-A OPEN no afecta tenant-B CLOSED)
// CB-03: Transición OPEN -> HALF_OPEN tras openDurationMs con ManualClock
// CB-04: Límite estricto halfOpenMaxProbes bajo ráfaga concurrente (excedente recibe err)
// CB-05: HALF_OPEN -> CLOSED al alcanzar successThreshold; fallo devuelve a OPEN
// CB-06: Emisión de eventos createEventEnvelope + redactObject en cada transición (sin filtrar secretos)
// CB-07: Cancelación con AbortSignal no dispara transiciones corruptas
```

### 3.2 Control de Flujo / Bulkhead (`FlowController`)
**Política (`readonly`):** `maxConcurrent`, `maxQueueDepth`, `queueTimeoutMs`, `fairnessStrategy`.  
**Contrato:** `FlowPermit` con liberación determinista e idempotente ante cancelación por `AbortSignal`.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
import assert from "node:assert/strict";
import { ManualClock } from "@lexsank/core-time";

// FC-01: Limita concurrencia activa exactamente a maxConcurrent por partición tenantId
// FC-02: Encola hasta maxQueueDepth y rechaza excedente sin excepciones
// FC-03: Timeout en cola al superar queueTimeoutMs usando ManualClock
// FC-04: Cancelación por AbortSignal mientras espera libera slot en cola (sin fugas de permiso)
// FC-05: Liberación idempotente de FlowPermit (release() doble no incrementa capacidad > maxConcurrent)
// FC-06: Respeto de fairnessStrategy entre prioridades y tenants bajo ráfaga asimétrica
```

### 3.3 Contrapresión Adaptativa (`BackpressureController`)
**Umbrales:** `highWatermark`, `lowWatermark`.  
**Estrategias:** `DROP_OLDEST`, `DROP_NEWEST`, `REJECT_FAST`, `THROTTLE_PRODUCER`.  
**Contrato:** presión normalizada `0..1` y `err(BACKPRESSURE_SATURATED)`.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
import assert from "node:assert/strict";

// BP-01: Presión normalizada permanece estrictamente en [0, 1] desde carga 0 hasta saturación
// BP-02: REJECT_FAST retorna err(BACKPRESSURE_SATURATED) sin lanzar excepciones al superar highWatermark
// BP-03: DROP_OLDEST descarta los elementos más antiguos y conserva los más recientes
// BP-04: DROP_NEWEST conserva los elementos ya admitidos y descarta los entrantes
// BP-05: THROTTLE_PRODUCER aplica retención controlada respetando AbortSignal
// BP-06: Histéresis correcta: no sale de estado saturado hasta bajar <= lowWatermark
```

### 3.4 Orquestación de Reintentos (`RetryOrchestrator`)
**Reutilización Nivel 0:** `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`.  
**Capacidades Nivel 1:** `retryBudget` por tenant, predicado `isRetryable`, verificación de `AbortSignal` antes de cada intento.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
import assert from "node:assert/strict";
import { ManualClock } from "@lexsank/core-time";

// RO-01: Errores no reintentables (isRetryable === false) abortan en el intento 1
// RO-02: Errores transitorios ejecutan backoff determinista vía computeBackoffMs + abortableSleep
// RO-03: Agotamiento de retryBudget por tenant corta reintentos sin afectar a otros tenants
// RO-04: AbortSignal disparado durante abortableSleep o antes del siguiente intento cancela de inmediato
// RO-05: InMemoryIdempotencyStore evita doble ejecución de operaciones idempotentes
// RO-06: Estrés de tormenta de fallos (thundering herd) respeta límite global y presupuesto
```

### 3.5 Limitador de Velocidad (`RateLimiter`)
**Algoritmos:** Token Bucket y Sliding Window con `ClockProvider.nowMs()` y claves `canonicalJson`.  
**Política:** `capacity`, `refillRatePerSec`, `windowMs`, `costPerRequest`.  
**Decisión (`RateLimitDecision`):** `allowed`, `remaining`, `resetAtMs`, `retryAfterMs`.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
import assert from "node:assert/strict";
import { ManualClock } from "@lexsank/core-time";

// RL-01: Token Bucket permite ráfaga hasta capacity y rechaza el exceso con allowed=false
// RL-02: Recarga determinista usando ManualClock.advanceMs según refillRatePerSec
// RL-03: Sliding Window expira solicitudes fuera de windowMs y recalcula remaining/resetAtMs
// RL-04: costPerRequest > 1 descuenta exactamente el costo solicitado o rechaza sin consumo parcial
// RL-05: Claves canónicas vía canonicalJson: objetos equivalentes con distinto orden de llaves comparten bucket
// RL-06: retryAfterMs >= 0 exacto cuando allowed === false; 0 cuando allowed === true
```

---

## 4. Pipeline Unificado de Validación e Integración

### 4.1 Orden del Pipeline en Runtime
```text
RateLimiter -> CircuitBreaker -> FlowController (Bulkhead) -> Backpressure -> RetryOrchestrator
```

### 4.2 Escenario de Integración End-to-End con `ManualClock`
1. **Ráfaga inicial multi-tenant:** dispara `RateLimiter` en el tenant ruidoso sin degradar al tenant sano.
2. **Fallos transitorios en cascada:** consumen `retryBudget`, disparan `CircuitBreaker` a `OPEN` y protegen la cola de `FlowController`.
3. **Recuperación progresiva:** al avanzar `ManualClock`, se valida la histéresis de `BackpressureController` (`<= lowWatermark`) y el cierre ordenado del disyuntor (`HALF_OPEN -> CLOSED`).

### 4.3 Etapas de Validación en CI / Local
1. **Auditoría de gobernanza:** `node scripts/audit-governance.mjs` (encabezados de autoría, ESM, cero `any`, cero `JSON.stringify`, cero `Date.now()`, dependencias solo Nivel 0).
2. **Verificación de tipos:** `tsc --noEmit` en `packages/level-1/core-resilience-runtime`.
3. **Compilación de artefactos:** `tsc -b` generando `./dist/index.js` y `./dist/index.d.ts`.
4. **Suite unitaria y de integración:** ejecución de casos `CB-01..07`, `FC-01..06`, `BP-01..06`, `RO-01..06`, `RL-01..06` y flujo completo del pipeline.
