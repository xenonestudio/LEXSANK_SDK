<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-28 | Editado: 2026-12-28 -->

# Arquitectura, Contratos y Plan de Desarrollo — `@lexsank/core-resilience` (Nivel 1)

**Proyecto:** `LEXSANK_SDK`  
**Versión objetivo:** `0.2.0`  
**Fecha:** 2026-12-28 (America/Caracas)  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  
**Carpeta destino:** `lexsank_nexus`

---

## 1. Advertencia Crítica de Arquitectura — Primitivas de Nivel 0

> **Colisión de capa detectada en `packages/level-0/`:**  
> En `02-nivel-0-nucleo.md` ya existe un módulo `@lexsank/core-resilience` ubicado en `packages/level-0/` que provee las primitivas puras:
> - `computeBackoffMs`
> - `abortableSleep`
> - `InMemoryIdempotencyStore`
> - `OutboxRelay`
> - `SlidingWindowRateLimiter`
>
> Para respetar el aislamiento unidireccional exigido por `AGENTS.md` (donde `packages/level-0/*` mantiene cero dependencias externas y prohibición estricta de importar módulos de Nivel 1):
> 1. **No mezclar** la orquestación de Nivel 1 dentro de `packages/level-0/core-resilience`.
> 2. **Mantener las primitivas puras en Nivel 0** sin modificar sus contratos base.
> 3. **Crear la capa de orquestación avanzada en Nivel 1** (por ejemplo, `@lexsank/core-resilience-runtime` o separando subrutas explícitas) consumiendo `packages/level-0/*`, evitando dependencias circulares e importaciones horizontales entre paquetes hermanos de Nivel 1.

---

## 2. Reglas de Gobernanza y Nivel 1 Aplicadas

Según `AGENTS.md`, `audit-governance.mjs` y los patrones verificados en `LEXSANK_SDK v0.2.0`:

- **Encabezado obligatorio en todo archivo fuente:**  
  `// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`
- **Empaquetado ESM y TypeScript estricto:**  
  `"type": "module"`, exports `"."` hacia `./dist/index.js` y `./dist/index.d.ts`, scripts `"build": "tsc -b"` y `"typecheck": "tsc --noEmit"`. Imports relativos internos con extensión `.js`.
- **Importaciones permitidas (solo Nivel 0):**
  - `@lexsank/core-kernel`
  - `@lexsank/core-time`
  - `@lexsank/core-canonical`
  - `@lexsank/core-crypto`
  - `@lexsank/core-patterns`
  - Primitivas de `@lexsank/core-resilience` (Nivel 0)
- **Importaciones prohibidas:** cero imports directos hacia paquetes hermanos de Nivel 1 (`core-security`, `core-ai`, `core-sync`, `core-scheduler`, `core-telemetry`, `core-audit`) ni dependencias inversas hacia `@lexsank/adapter-*`.
- **Contratos transversales obligatorios:**
  - Retorno explícito `Result<T, ResilienceError>` (`ok` / `err`) sin excepciones no controladas ni uso de `any`.
  - `ExecutionContext` (`tenantId`, `correlationId`, `causationId?`, `actorId?`, `signal?`) en todo flujo asíncrono, respetando `AbortSignal` y `assertActiveContext(context)`.
  - Eventos creados exclusivamente con `createEventEnvelope` y sanitizados con `redactObject`.
- **Determinismo y seguridad:**
  - Tiempo inyectado mediante `ClockProvider` (prohibido `Date.now()` o `new Date()` directos).
  - Serialización y claves deterministas con `canonicalJson` / `canonicalEquals` (prohibido `JSON.stringify` directo en Nivel 1).
  - Comparaciones de tokens o secretos en tiempo constante mediante `timingSafeEqualHex` / `timingSafeEqualBytes` cuando aplique.

---

## 3. Subsistemas y Contratos Principales

### 3.1 Disyuntores (`CircuitBreakerEngine`)
- **Estados:** `CLOSED`, `OPEN`, `HALF_OPEN` aislados por `tenantId` y `resourceKey`.
- **Política (`readonly`):** `failureThreshold`, `successThreshold`, `rollingWindowMs`, `openDurationMs`, `halfOpenMaxProbes`.
- **Operación:** `execute(ctx, key, fn)` retornando `Result<T, ResilienceError>`.
- **Observabilidad:** emite eventos sellados con `createEventEnvelope` y sanitizados con `redactObject` ante cada transición de estado.

### 3.2 Control de Flujo / Bulkhead (`FlowController`)
- **Mecanismo:** semáforos y particiones bulkhead por `tenantId` y prioridad.
- **Política:** `maxConcurrent`, `maxQueueDepth`, `queueTimeoutMs`, `fairnessStrategy`.
- **Garantía:** `FlowPermit` con liberación determinista y segura ante cancelación por `AbortSignal`.

### 3.3 Contrapresión Adaptativa (`BackpressureController`)
- **Umbrales:** `highWatermark` y `lowWatermark`.
- **Estrategias explícitas:** `DROP_OLDEST`, `DROP_NEWEST`, `REJECT_FAST`, `THROTTLE_PRODUCER`.
- **Contrato:** expone presión normalizada (`0..1`) y retorna `err(BACKPRESSURE_SATURATED)` de forma controlada sin lanzar excepciones.

### 3.4 Orquestación de Reintentos (`RetryOrchestrator`)
- **Reutilización de Nivel 0:** envuelve `computeBackoffMs` y `abortableSleep`.
- **Capacidades de Nivel 1:** presupuesto de reintentos por tenant (`retryBudget`), predicado `isRetryable` (transitorios vs. permanentes), soporte de idempotencia mediante `InMemoryIdempotencyStore` y verificación estricta de `AbortSignal` antes de cada intento.

### 3.5 Limitación de Velocidad (`RateLimiter`)
- **Algoritmos deterministas:** Token Bucket y Sliding Window basados en `ClockProvider.nowMs()` y claves canónicas con `canonicalJson`.
- **Contrato de política:** `capacity`, `refillRatePerSec`, `windowMs`, `costPerRequest`.
- **Decisión (`RateLimitDecision`):** `allowed`, `remaining`, `resetAtMs`, `retryAfterMs`.

---

## 4. Pipeline de Ejecución Sugerido

```text
RateLimiter
  -> CircuitBreaker
    -> FlowController (Bulkhead)
      -> Backpressure
        -> RetryOrchestrator
```

---

## 5. Integración Desacoplada (Puentes y Adaptadores)

Los adaptadores o puentes hacia `@lexsank/core-audit` y `@lexsank/core-telemetry` deben implementarse **únicamente** en `packages/app-shell` o `packages/bridges/*`, consumiendo los eventos generados mediante `createEventEnvelope` y `redactObject`.

---

## 6. Plan de Desarrollo (Para Google Antigravity)

1. **Fase 0 — Confirmación de Nombre y Límite de Capa:**  
   Definir si la capa de Nivel 1 se alojará en `packages/level-1/core-resilience-runtime` (recomendado para evitar colisión con `packages/level-0/core-resilience`) y crear `package.json`, `tsconfig.json` y `src/index.ts`.
2. **Fase 1 — Contratos Base y Errores Tipados:**  
   Implementar `ResilienceError` (extendiendo `KernelError`), políticas `readonly`, tipos de decisión y helpers de claves canónicas (`canonicalJson`).
3. **Fase 2 — Subsistemas Deterministas Core:**  
   Implementar `CircuitBreakerEngine`, `RateLimiter` (Token Bucket y Sliding Window) y `BackpressureController` con `ClockProvider`.
4. **Fase 3 — Concurrencia y Reintentos:**  
   Implementar `FlowController` (Bulkhead con `AbortSignal`) y `RetryOrchestrator` reutilizando `computeBackoffMs`, `abortableSleep` e `InMemoryIdempotencyStore` de Nivel 0.
5. **Fase 4 — Pipeline Unificado y Pruebas:**  
   Componer el pipeline completo (`RateLimiter -> CircuitBreaker -> FlowController -> Backpressure -> RetryOrchestrator`) y añadir pruebas unitarias y de estrés deterministas usando `ManualClock`.
6. **Fase 5 — Gobernanza y Auditoría:**  
   Registrar el paquete en `level1Dirs` dentro de `scripts/audit-governance.mjs` y ejecutar:
   ```bash
   npm run build:v020 && npm run audit:arch
   ```
