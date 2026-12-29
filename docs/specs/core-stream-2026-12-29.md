# Arquitectura, Contratos, Límites y Plan de Desarrollo: @lexsank/core-stream

**Fecha:** 2026-12-29 **Módulo:** `@lexsank/core-stream` **Nivel:** Nivel 1 (Sin dependencias externas ni módulos nativos)  
\---

## 1\. Visión General y Arquitectura

`@lexsank/core-stream` provee primitivas y tuberías reactivas asíncronas deterministas, ligeras y portables para el ecosistema LexSank. Está diseñado bajo el **Nivel 1**, garantizando una ejecución puramente isomórfica y autocontenida, sin dependencias de terceros ni módulos nativos de Node.js (`node:stream`, `node:events`, etc.), lo que permite su uso en servidores, entornos edge y navegadores.

### Componentes Arquitectónicos

1. **Fuente e Iterable Asíncrono (`StreamSource` / `AsyncIterable<StreamChunk<T>>`):** Abstracción pull-based estandarizada sobre iterables asíncronos con metadatos de secuencia (`seq`), marca de tiempo y soporte nativo de cancelación cooperativa mediante `AbortSignal`.  
2. **Controlador de Contrapresión (`BackpressureController`):** Gestión explícita de cola acotada con marcas de agua (`highWaterMark` / `lowWaterMark`) y políticas configurables: `block` (espera al consumidor), `drop-oldest`, `drop-newest` y `error`.  
3. **Operadores y Composición de Tuberías (`StreamOperator` / `StreamPipeline`):** Transformaciones puras, perezosas y componibles (`map`, `filter`, `flatMap`, `batch`, `throttle`, `debounce`, `take`, `merge`, `zip`) ejecutadas sin buffering innecesario.  
4. **Sumidero y Difusión en Tiempo Real (`StreamSink` / `StreamMulticast`):** Consumo terminal seguro con manejo de errores estructurado, cierre ordenado (`flush` / `dispose`) y fan-out controlado hacia múltiples suscriptores en tiempo real.

\---

## 2\. Contratos e Interfaces (TypeScript)

`export type BackpressurePolicy =`  
  `| "block"`  
  `| "drop-oldest"`  
  `| "drop-newest"`  
  `| "error";`

`export interface StreamChunk<T = unknown> {`  
  `readonly seq: number;`  
  `readonly timestamp: string;`  
  `readonly payload: T;`  
  `readonly meta?: Readonly<Record<string, unknown>>;`  
`}`

`export interface BackpressureOptions {`  
  `readonly highWaterMark: number;`  
  `readonly lowWaterMark?: number;`  
  `readonly policy: BackpressurePolicy;`  
`}`

`export interface StreamStats {`  
  `readonly produced: number;`  
  `readonly consumed: number;`  
  `readonly dropped: number;`  
  `readonly buffered: number;`  
`}`

`export interface StreamSource<T = unknown> extends AsyncIterable<StreamChunk<T>> {`  
  `readonly id: string;`  
  `close(reason?: unknown): Promise<void>;`  
`}`

`export type StreamOperator<TIn, TOut> = (`  
  `source: AsyncIterable<StreamChunk<TIn>>,`  
  `signal?: AbortSignal`  
`) => AsyncIterable<StreamChunk<TOut>>;`

`export interface StreamSink<T = unknown> {`  
  `write(chunk: StreamChunk<T>, signal?: AbortSignal): Promise<void>;`  
  `flush(): Promise<void>;`  
  `close(error?: unknown): Promise<void>;`  
`}`

`export interface StreamSubscription {`  
  `readonly active: boolean;`  
  `unsubscribe(): Promise<void>;`  
`}`

`export interface ICoreStream<T = unknown> {`  
  `pipe<TNext>(operator: StreamOperator<T, TNext>): ICoreStream<TNext>;`  
  `to(sink: StreamSink<T>, signal?: AbortSignal): Promise<StreamStats>;`  
  `subscribe(`  
    `onChunk: (chunk: StreamChunk<T>) => void | Promise<void>,`  
    `options?: {`  
      `readonly signal?: AbortSignal;`  
      `readonly backpressure?: BackpressureOptions;`  
      `readonly onError?: (err: unknown) => void;`  
      `readonly onComplete?: () => void;`  
    `}`  
  `): StreamSubscription;`  
  `stats(): StreamStats;`  
`}`  
\---

## 3\. Límites de Capa (Layer Boundaries)

* **Capa 0 (Runtime / Primitivas Base):** Tipos inmutables, `AbortController` / `AbortSignal`, temporizadores estándar del runtime y utilidades de serialización determinista.  
* **Capa 1 (`@lexsank/core-stream`):** Tuberías reactivas asíncronas, adaptadores sobre `AsyncIterable`, control de contrapresión, operadores puros de composición en tiempo real y difusión multicast en memoria. **Prohibido:** dependencias externas de npm, módulos nativos de Node.js, acceso a red, sistema de archivos o estado global mutable.  
* **Capa 2 (Adaptadores de Transporte y E/S):** Puentes específicos hacia WebSockets, SSE, HTTP Streaming, Web Streams (`ReadableStream`/`WritableStream`), colas de mensajes y almacenamiento (ej. integración con `@lexsank/core-store`).  
* **Capa 3 (Aplicación y Dominio LexSank):** Flujos de negocio, pipelines de inferencia/evaluación en tiempo real, orquestación de agentes y telemetría de aplicación.

\---

## 4\. Plan de Desarrollo

| Fase | Hito | Descripción | Estado |
| :---- | :---- | :---- | :---- |
| **Fase 1** | Especificación y Contratos | Definición de interfaces inmutables, políticas de contrapresión, límites de capa y contrato de `ICoreStream`. | **Completado (2026-12-29)** |
| **Fase 2** | Motor Base y Contrapresión | Implementación de `StreamSource`, cola acotada y `BackpressureController` con soporte de `AbortSignal`. | En Progreso |
| **Fase 3** | Operadores y Composición | Implementación de operadores perezosos (`map`, `filter`, `batch`, `throttle`, `debounce`, `merge`, `zip`) y `StreamPipeline`. | Planeado |
| **Fase 4** | Multicast y Suite de Pruebas | Difusión en tiempo real, drenado/cierre ordenado y pruebas unitarias de contrapresión, cancelación y fugas de memoria. | Planeado |
| **Fase 5** | Publicación y Estabilización | Auditoría de cero dependencias, verificación isomórfica (Node/Edge/Browser) y empaquetado final. | Planeado |

\---

## 5\. Actualización Arquitectónica Cruzada (2026-12-29)

### 5.1 Delimitación y Dependencias Cruzadas

* Los timestamps de `StreamChunk.timestamp` se generan mediante `ClockProvider` (`@lexsank/core-time`) para garantizar determinismo en pruebas y reproducción de tuberías.  
* La verificación de integridad o firmas de chunks, si se requiere, se delega a `@lexsank/core-crypto`.

### 5.2 Contratos Unificados (`Result` y `ClockProvider`)

Los errores de tubería, contrapresión y sumideros se expresan con `Result<T, StreamError>` (`@lexsank/core-kernel`) y el reloj se inyecta vía `ClockProvider` (`@lexsank/core-time`).  
`import type { Result } from "@lexsank/core-kernel";`  
`import type { ClockProvider } from "@lexsank/core-time";`

`export interface StreamRuntimeOptions {`  
  `readonly clock?: ClockProvider;`  
  `readonly limits?: StreamPerformanceBounds;`  
  `readonly signal?: AbortSignal;`  
`}`

### 5.3 Cotas de Rendimiento por Defecto

| Parámetro | Valor por defecto | Descripción |
| :---- | :---- | :---- |
| `defaultHighWaterMark` | `256` | Capacidad máxima de buffer antes de aplicar contrapresión |
| `defaultLowWaterMark` | `64` | Umbral de reanudación de la cola acotada |
| `maxSubscribers` | `64` | Suscriptores simultáneos máximos en `StreamMulticast` |
| `maxChunkBytes` | `262144` (256 KiB) | Tamaño máximo de payload por chunk |
| `flushTimeoutMs` | `1000` ms | Timeout cooperativo para `flush` y cierre ordenado |

