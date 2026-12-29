<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos y Plan de Desarrollo — `@lexsank/core-observability` (Nivel 1)

**Proyecto:** `LEXSANK_SDK`  
**Versión objetivo:** `0.2.0`  
**Fecha:** 2026-12-29 (America/Caracas)  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  
**Carpeta destino:** `lexsank_nexus`  
**Restricción clave:** Cero dependencias externas y cero módulos nativos de Node.js.

---

## 1. Resumen Ejecutivo y Alcance

`@lexsank/core-observability` es el paquete de **Nivel 1** encargado de unificar la observabilidad determinista, causal y portable en `LEXSANK_SDK`. Provee cuatro pilares desacoplados mediante puertos puros:

1. **Trazabilidad distribuida** con propagación de contexto **W3C Trace Context** (`traceparent` / `tracestate`) acoplada a marcas de tiempo causales **HLC** (*Hybrid Logical Clock*).
2. **Métricas causales** (contadores, *gauges* e histogramas de memoria acotada) correlacionadas con `tenantId`, `traceId`, `spanId` y estampa `hlc`.
3. **Enrutador de eventos de observabilidad** con filtrado por inquilino y tópico, redacción obligatoria de datos sensibles y control de contrapresión (*backpressure*) determinista.
4. **Puertos de Nivel 1** (*Ports & Adapters*) para exportación de trazas, métricas y eventos sin acoplarse a SDKs de terceros (OpenTelemetry, Prometheus, OTLP, etc.), los cuales residirán exclusivamente en `@lexsank/adapter-*`.

---

## 2. Reglas de Gobernanza y Límites de Capa

De acuerdo con `AGENTS.md`, `audit-governance.mjs` y los estándares de `LEXSANK_SDK v0.2.0`:

- **Encabezado obligatorio en todo archivo fuente:**  
  `// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`
- **Empaquetado ESM y TypeScript estricto:**  
  `"type": "module"`, exportaciones `"."` hacia `./dist/index.js` y `./dist/index.d.ts`, scripts `"build": "tsc -b"` y `"typecheck": "tsc --noEmit"`. Importaciones relativas internas con extensión `.js`.
- **Cero dependencias externas y cero módulos nativos:**  
  Prohibido importar paquetes de terceros en `dependencies` y módulos nativos (`node:crypto`, `node:perf_hooks`, `node:async_hooks`, `node:fs`, etc.) para garantizar ejecución idéntica en Node.js, navegadores, *edge workers* y entornos aislados.

### 2.1 Importaciones Permitidas (solo Nivel 0)
- `@lexsank/core-kernel` (`Result`, `ok`, `err`, `ExecutionContext`, `assertActiveContext`, `createEventEnvelope`)
- `@lexsank/core-time` (`ClockProvider`, primitivas HLC si están expuestas en Nivel 0)
- `@lexsank/core-canonical` (`canonicalJson`, `canonicalEquals`, `redactObject`)
- `@lexsank/core-crypto` (generación/validación determinista o CSPRNG abstracto inyectable para IDs y comparaciones seguras)
- `@lexsank/core-patterns` (primitivas de estado, ring buffers o utilidades puras)

### 2.2 Importaciones Prohibidas
- **Cero importaciones horizontales** hacia paquetes hermanos de Nivel 1 (`core-security`, `core-ai`, `core-sync`, `core-scheduler`, `core-resilience-runtime`, `core-memory`, etc.).
- **Cero importaciones inversas** desde `@lexsank/adapter-*` o capas de aplicación.
- **Prohibiciones de tiempo real y serialización no determinista:**  
  Prohibido usar `Date.now()`, `new Date()`, `Math.random()` o `JSON.stringify()` directamente; todo tiempo debe provenir de `ClockProvider`, toda aleatoriedad de un puerto `IdGeneratorPort` y toda serialización de `canonicalJson`.

---

## 3. Arquitectura y Subsistemas

### 3.1 Trazabilidad Distribuida (W3C Trace Context + HLC)
- **Propagación W3C:** Parser y serializador estricto de `traceparent` (versión `00`, `traceId` de 32 hex en minúsculas, `parentId`/`spanId` de 16 hex en minúsculas, `traceFlags` de 2 hex) y `tracestate` (con límites de entradas y tamaño conforme al estándar W3C).
- **Orden causal HLC:** Cada `Span` y evento hijo avanza el reloj lógico híbrido local (`tick()`) al iniciar/finalizar, y realiza `merge(remoteHlc)` al extraer contexto remoto. Esto permite reconstruir el orden causal (*happens-before*) incluso con deriva de reloj entre nodos.
- **Ciclo de vida del Span:** Estados `ACTIVE`, `ENDED`, `CANCELLED`. Todo método asíncrono recibe `ExecutionContext` y verifica `assertActiveContext(ctx)` para respetar `AbortSignal`.
- **Muestreo puro (`SamplerPort`):** Decisiones deterministas (`DROP`, `RECORD_ONLY`, `RECORD_AND_SAMPLE`) basadas en ratio, nombre del span o atributos de `tenantId`.

### 3.2 Métricas Causales (`CausalMetricsEngine`)
- **Instrumentos soportados:**
  - `Counter`: acumuladores monotónicos no negativos.
  - `Gauge`: valores instantáneos (suben o bajan).
  - `Histogram`: distribución con cubetas (*buckets*) predefinidas y resumen de `count`, `sum`, `min`, `max`.
- **Aislamiento y cardinalidad:** Particionado lógico por `tenantId` + nombre de métrica + etiquetas sanitizadas (`canonicalJson`). Límite estricto de series activas (`maxSeries`) con política de descarte/evicción determinista (`DROP_NEW` o `EVICT_OLDEST`) para evitar fugas de memoria.
- **Enlace causal:** Cada muestra (`CausalMetricSample`) adjunta opcionalmente `traceId`, `spanId` y `hlc` para vincular picos de latencia o errores con trazas exactas.

### 3.3 Enrutador de Eventos (`ObservabilityEventRouter`)
- **Empaquetado y redacción obligatoria:** Todos los eventos de observabilidad se envuelven con `createEventEnvelope` y sus cargas útiles pasan por `redactObject` antes de entregarse a cualquier suscriptor o puerto externo.
- **Enrutamiento determinista:** Registro de suscriptores por coincidencia exacta o prefijo de tópico (ej. `obs.trace.*`, `obs.metric.*`, `obs.alert.*`) con orden de entrega estable.
- **Contrapresión y aislamiento de fallos:** Cola circular acotada (`maxQueueSize`). Un fallo en un suscriptor o `EventSinkPort` no interrumpe a los demás ni propaga excepciones no controladas; se reporta mediante `Result.err` o contador interno de descartes.

### 3.4 Puertos de Nivel 1 (Interfaces de Salida y Entrada)
- `ContextPropagatorPort`: `extract(headers)` / `inject(ctx, headers)`.
- `IdGeneratorPort`: `nextTraceId()` (32 hex) / `nextSpanId()` (16 hex).
- `SamplerPort`: `shouldSample(input)`.
- `SpanExporterPort`: `exportSpans(ctx, spans)` -> `Promise<Result<void, ObservabilityError>>`.
- `MetricsSinkPort`: `flushMetrics(ctx, samples)` -> `Promise<Result<void, ObservabilityError>>`.
- `EventSinkPort`: `emit(ctx, event)` -> `Promise<Result<void, ObservabilityError>>`.

---

## 4. Contratos TypeScript Principales

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

import type { ExecutionContext, Result } from "@lexsank/core-kernel";

export type ObservabilityErrorCode =
  | "INVALID_TRACEPARENT"
  | "INVALID_TRACESTATE"
  | "INVALID_HLC_STAMP"
  | "CONTEXT_ABORTED"
  | "SPAN_ALREADY_ENDED"
  | "CARDINALITY_LIMIT_EXCEEDED"
  | "QUEUE_FULL"
  | "EXPORTER_FAILURE"
  | "INVALID_ARGUMENT";

export interface ObservabilityError {
  readonly code: ObservabilityErrorCode;
  readonly message: string;
  readonly cause?: unknown;
}

export interface HlcStamp {
  readonly wallTimeMs: number;
  readonly logical: number;
  readonly nodeId: string;
}

export interface W3CTraceContext {
  readonly version: "00";
  readonly traceId: string;      // 32 lowercase hex
  readonly parentId: string;     // 16 lowercase hex
  readonly traceFlags: number;   // 0x01 = sampled
  readonly traceState?: ReadonlyMap<string, string>;
}

export interface CausalContext {
  readonly trace: W3CTraceContext;
  readonly hlc: HlcStamp;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly causationId?: string;
}

export type SpanStatusCode = "UNSET" | "OK" | "ERROR";

export interface SpanRecord {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly tenantId: string;
  readonly name: string;
  readonly startHlc: HlcStamp;
  readonly endHlc?: HlcStamp;
  readonly startWallMs: number;
  readonly endWallMs?: number;
  readonly status: SpanStatusCode;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export type MetricKind = "COUNTER" | "GAUGE" | "HISTOGRAM";

export interface CausalMetricSample {
  readonly kind: MetricKind;
  readonly name: string;
  readonly tenantId: string;
  readonly value: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly hlc: HlcStamp;
  readonly traceId?: string;
  readonly spanId?: string;
}

export interface SpanExporterPort {
  exportSpans(
    ctx: ExecutionContext,
    spans: readonly SpanRecord[],
  ): Promise<Result<void, ObservabilityError>>;
}

export interface MetricsSinkPort {
  flushMetrics(
    ctx: ExecutionContext,
    samples: readonly CausalMetricSample[],
  ): Promise<Result<void, ObservabilityError>>;
}

export interface EventSinkPort {
  emit(
    ctx: ExecutionContext,
    event: Readonly<Record<string, unknown>>,
  ): Promise<Result<void, ObservabilityError>>;
}
```

---

## 5. Seguridad, Determinismo y Manejo de Fallos

- **Sin excepciones no controladas:** Toda operación pública potencialmente falible devuelve `Result<T, ObservabilityError>`.
- **Sanitización obligatoria:** Ningún atributo de span, etiqueta de métrica o payload de evento se exporta sin pasar por `redactObject`.
- **Memoria acotada:** Tanto el buffer de spans pendientes como el registro de series de métricas y la cola del enrutador tienen límites configurables explícitos (`maxBufferSize`, `maxSeries`, `maxQueueSize`).
- **Aislamiento multi-inquilino:** Toda clave interna de almacenamiento o agregación incluye `tenantId` como prefijo obligatorio.

---

## 6. Plan de Desarrollo por Fases

| Fase | Entregable | Criterio de Salida |
| :--- | :--- | :--- |
| **Fase 0 — Base** | `package.json`, `tsconfig.json`, `src/index.ts`, tipos de error, puertos y contratos base. | `build` y `typecheck` en verde; cero dependencias externas. |
| **Fase 1 — Trazabilidad W3C + HLC** | Parser/serializador `traceparent`/`tracestate`, integración HLC (`tick`/`merge`), `Tracer`, `Span` y `InMemorySpanExporter`. | Pruebas unitarias de conformidad W3C y ordenamiento causal HLC. |
| **Fase 2 — Métricas Causales** | `CausalMetricsEngine` (`Counter`, `Gauge`, `Histogram`), control de cardinalidad, correlación causal e `InMemoryMetricsSink`. | Pruebas deterministas con `ClockProvider` simulado y límites de series. |
| **Fase 3 — Enrutador de Eventos** | `ObservabilityEventRouter` con `createEventEnvelope`, `redactObject`, filtros por tópico/tenant y contrapresión. | Pruebas de aislamiento ante fallos de suscriptores y redacción PII. |
| **Fase 4 — Auditoría y Cierre** | Revisión con `audit-governance.mjs`, pruebas de integración extremo a extremo y documentación de adaptadores sugeridos (Nivel 2+). | 0 violaciones de capa, 0 imports prohibidos, cobertura crítica verificada. |

---

## 7. Criterios de Aceptación

1. El paquete compila en modo estricto ESM con cero dependencias externas y cero imports de módulos nativos de Node.js.
2. Cumple el aislamiento unidireccional: solo importa de `@lexsank/core-*` (Nivel 0).
3. Propagación W3C (`traceparent` / `tracestate`) validada contra vectores inválidos (versión desconocida, IDs en cero, longitudes incorrectas).
4. Reloj HLC garantiza monotonicidad causal ante saltos hacia atrás del reloj físico.
5. Todas las salidas de observabilidad están sanitizadas con `redactObject` y acotadas en memoria.
