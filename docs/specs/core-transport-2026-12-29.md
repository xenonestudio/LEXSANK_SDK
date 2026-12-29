<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo — `@lexsank/core-transport`

**Proyecto:** `LEXSANK_SDK` (`packages/level-1/core-transport`)  
**Capa:** Nivel 1 — Dominio Puro  
**Fecha:** 29 de diciembre de 2026  
**Versión objetivo:** `0.3.0` (evolución sobre base `v0.2.0`)  
**Autor / Firma:** LexSank - <lexsank@lexsank.xyz> - <http://lexsank.xyz>

---

## 1. Propósito y Principios en Nivel 1

`@lexsank/core-transport` define el plano de abstracción, enrutamiento determinista, serialización binaria/canónica y cifrado en tránsito de **LEXSANK_SDK**, operando estrictamente como **dominio puro de Nivel 1**:

1. **Cero dependencias externas y cero módulos nativos:** Solo ECMAScript 2022+ y APIs estándar de plataforma (`WebCrypto`, `TextEncoder`/`TextDecoder`, `DataView`, `Uint8Array`, `AbortSignal`). Prohibido importar `node:net`, `node:tls`, `node:http`, `node:crypto`, `ws` o librerías de terceros.
2. **Aislamiento unidireccional estricto:** Consume exclusivamente paquetes de **Nivel 0** (`@lexsank/core-kernel`, `@lexsank/core-canonical`, `@lexsank/core-time`, `@lexsank/core-crypto`, `@lexsank/core-patterns`, `@lexsank/core-resilience`). Prohibido importar paquetes hermanos de Nivel 1 (la integración con `core-telemetry`, `core-audit`, `core-p2p` o `core-rbac` ocurre en Nivel 2 vía puertos o puentes).
3. **Errores explícitos (`Result<T, TransportError>`):** Ninguna operación de transporte, serialización, enrutamiento o cifrado lanza excepciones no controladas.
4. **Determinismo temporal y trazabilidad:** Prohibido usar `Date.now()` o `new Date()` directamente; se inyecta siempre `ClockProvider` / `BoundedHlcClock` y todo flujo asíncrono recibe `ExecutionContext` respetando `AbortSignal`.
5. **Seguridad y privacidad por defecto:** Redacción automática de cabeceras/payloads sensibles en logs y errores mediante `redactObject`, comparación en tiempo constante (`timingSafeEqualBytes`), saneamiento anti-prototype-pollution y borrado seguro de claves efímeras (`zeroizeBytes`).

---

## 2. Estructura de Directorios y Módulos

```text
packages/level-1/core-transport/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts                  # Barril público de exportaciones
│   ├── errors.ts                 # TransportError y códigos tipados
│   ├── types.ts                  # TransportEnvelope, ProtocolId, TransportOptions, ChannelStats
│   ├── ports.ts                  # Puertos para adaptadores L2 (TransportAdapter, ConnectionHandle)
│   ├── framing.ts                # Protocolo de tramas binarias (header compacto + payload + límites)
│   ├── codec.ts                  # Serialización eficiente (Binary/Compact JSON) con límites anti-DoS
│   ├── crypto-channel.ts         # Cifrado en tránsito AEAD (AES-GCM 256 + IV 96-bit + AAD + anti-replay)
│   ├── router.ts                 # Enrutador determinista basado en PatternIndex (anti-ReDoS)
│   ├── multiplexer.ts            # Multiplexación lógica de streams/tópicos con backpressure acotado
│   └── transport-engine.ts       # Orquestador unificado (envío, recepción, retry/backoff y cierre limpio)
└── tests/
    ├── framing-codec.test.ts     # Round-trip, endianness, límites de tamaño y anti-prototype-pollution
    ├── crypto-channel.test.ts    # AEAD, AAD binding, rechazo de replay y zeroize de claves
    ├── router.test.ts            # Enrutamiento por patrones, prioridades y aislamiento por tenantId
    └── multi-protocol.test.ts    # Conmutación y fallback entre adaptadores simulados (sin red real)
```

---

## 3. Límites de Capa y Matriz de Dependencias

| Capa / Paquete | Rol respecto a `@lexsank/core-transport` | Permitido |
| :--- | :--- | :--- |
| **Nivel 0:** `@lexsank/core-kernel` | `Result<T, E>`, `ExecutionContext`, `SECURITY_LEVEL`, `createEventEnvelope` | Sí |
| **Nivel 0:** `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals`, `redactObject` | Sí |
| **Nivel 0:** `@lexsank/core-time` | `ClockProvider`, `BoundedHlcClock`, `createIdGenerator` | Sí |
| **Nivel 0:** `@lexsank/core-crypto` | `safeRandomBytes`, `timingSafeEqualBytes`, `zeroizeBytes`, `digestHex`, puertos PQC | Sí |
| **Nivel 0:** `@lexsank/core-patterns` | `PatternIndex<T>`, `matchesPattern` (enrutamiento sin ReDoS) | Sí |
| **Nivel 0:** `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `SlidingWindowRateLimiter`, `InMemoryIdempotencyStore` | Sí |
| **Nivel 1 hermanos** (`core-p2p`, `core-audit`, `core-telemetry`, etc.) | Sin importación directa | **No** |
| **Nivel 2** (`adapter-sockets-web`, `adapter-sockets-node`, `adapter-pqc-node`) | Implementan `TransportAdapter` e inyectan I/O real (WS, WebRTC, TCP/TLS, PQC) | Inversión de control |

---

## 4. Contratos Principales (TypeScript Estricto)

Diseñados bajo `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true` y `verbatimModuleSyntax: true`.

### 4.1. Tipos Base y Envoltorio (`types.ts`)

```ts
import type { ExecutionContext, Result } from "@lexsank/core-kernel";

export type ProtocolId =
  | "in-memory"
  | "ws"
  | "wss"
  | "webrtc-dc"
  | "tcp"
  | "tls"
  | "custom";

export type CodecFormat = "canonical-json" | "binary-frame-v1";

export type TransportErrorCode =
  | "INVALID_FRAME"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_PROTOCOL"
  | "ROUTE_NOT_FOUND"
  | "CODEC_ERROR"
  | "CRYPTO_ERROR"
  | "REPLAY_DETECTED"
  | "BACKPRESSURE_LIMIT"
  | "RATE_LIMITED"
  | "ABORTED"
  | "TIMEOUT"
  | "ADAPTER_ERROR"
  | "FORBIDDEN_KEY";

export interface TransportError {
  readonly code: TransportErrorCode;
  readonly message: string;
  readonly protocol?: ProtocolId;
  readonly route?: string;
  readonly retryable: boolean;
}

export interface TransportHeaders {
  readonly tenantId: string;
  readonly correlationId: string;
  readonly messageId: string;
  readonly sequence: bigint;
  readonly timestampMs: number;
  readonly codec: CodecFormat;
  readonly encrypted: boolean;
  readonly keyId?: string;
  readonly contentType?: string;
}

export interface TransportEnvelope<TPayload = Uint8Array> {
  readonly version: 1;
  readonly protocol: ProtocolId;
  readonly topic: string;
  readonly headers: TransportHeaders;
  readonly payload: TPayload;
}
```

### 4.2. Puerto Multi-Protocolo para Nivel 2 (`ports.ts`)

```ts
export interface TransportSendOptions {
  readonly context: ExecutionContext;
  readonly timeoutMs?: number;
  readonly priority?: "high" | "normal" | "low";
  readonly idempotencyKey?: string;
}

export interface TransportAdapter {
  readonly protocol: ProtocolId;
  readonly maxFrameBytes: number;
  isAvailable(): boolean;
  send(
    frame: Uint8Array,
    target: string,
    options: TransportSendOptions
  ): Promise<Result<void, TransportError>>;
  onReceive(
    handler: (frame: Uint8Array, source: string) => void
  ): () => void;
  close(reason?: string): Promise<Result<void, TransportError>>;
}
```

---

## 5. Diseño de Subsistemas

### 5.1. Enrutamiento de Mensajes (`router.ts`)
- Basado en `PatternIndex<T>` de `@lexsank/core-patterns` con soporte de comodines `*` y `**` **sin expresiones regulares vulnerables a ReDoS**.
- Aislamiento estricto por `tenantId` (las rutas registradas para un tenant no interceptan mensajes de otro).
- Resolución determinista por especificidad (literal > `*` > `**`) y orden de registro.
- Soporte para **fallback multi-protocolo**: cada ruta puede declarar una lista ordenada de `ProtocolId` preferidos (ej. `["webrtc-dc", "wss", "tls"]`).

### 5.2. Serialización Eficiente y Framing (`framing.ts`, `codec.ts`)
- **Formato binario compacto (`binary-frame-v1`):** cabecera fija en big-endian vía `DataView` (`magic` 2B + `version` 1B + `flags` 1B + `headerLen` 4B + `payloadLen` 4B + `sequence` 8B) evitando copias innecesarias mediante `subarray`.
- **Fallback canónico (`canonical-json`):** basado en `canonicalJson` para interoperabilidad y firmas/hashes reproducibles.
- **Límites anti-DoS:** `maxFrameBytes` (por defecto `1_048_576` bytes / 1 MiB), `maxHeaderBytes` (por defecto `16_384` bytes) y `maxDepth` para decodificación JSON.
- **Seguridad estructural:** rechazo inmediato de claves prohibidas (`__proto__`, `constructor`, `prototype`).

### 5.3. Cifrado en Tránsito en Nivel 1 (`crypto-channel.ts`)
- **AEAD estándar vía WebCrypto:** `AES-256-GCM` con IV único de 96 bits generado por `safeRandomBytes` (o contador estrictamente monótono bajo clave efímera de sesión).
- **AAD (Additional Authenticated Data):** vinculación criptográfica de `version | protocol | topic | tenantId | messageId | sequence | keyId` para impedir reordenamiento, sustitución de ruta o ataque cross-tenant.
- **Anti-replay:** ventana deslizante acotada por `sequence` y caché LRU/TTL de `messageId`.
- **Rotación y limpieza:** soporte de `keyId` para rotación sin corte y `zeroizeBytes` sobre buffers temporales de clave al cerrar el canal.
- **Extensibilidad PQC:** compatible con los puertos `HybridKemProvider` / `HybridSignatureProvider` de `@lexsank/core-crypto` (implementados en Nivel 2 por `@lexsank/adapter-pqc-node`).

### 5.4. Resiliencia, Backpressure y Multi-Protocolo (`multiplexer.ts`, `transport-engine.ts`)
- Colas acotadas por prioridad (`high`, `normal`, `low`) con descarte explícito (`BACKPRESSURE_LIMIT`) cuando se supera la capacidad máxima.
- Reintentos deterministas con `computeBackoffMs` y `abortableSleep` de `@lexsank/core-resilience`.
- Limitación de tasa por tenant/tópico mediante `SlidingWindowRateLimiter`.
- Deduplicación opcional de envíos usando `InMemoryIdempotencyStore`.

---

## 6. Plan de Desarrollo (Fases)

| Fase | Entregable | Criterio de Aceptación |
| :--- | :--- | :--- |
| **Fase 1** | Contratos base (`types.ts`, `errors.ts`, `ports.ts`, `index.ts`) | Compilación limpia en `ES2022`/`NodeNext` con `strict: true` y 0 dependencias externas. |
| **Fase 2** | Framing binario y Codec (`framing.ts`, `codec.ts`) | Round-trip sin pérdida, límites `maxFrameBytes` verificados y bloqueo anti-prototype-pollution. |
| **Fase 3** | Cifrado en tránsito (`crypto-channel.ts`) | AEAD `AES-256-GCM`, verificación de AAD, detección de replay y limpieza `zeroizeBytes`. |
| **Fase 4** | Enrutador y Multiplexor (`router.ts`, `multiplexer.ts`) | Enrutamiento O(1)/memoizado anti-ReDoS, aislamiento multi-tenant y control de backpressure. |
| **Fase 5** | Motor unificado (`transport-engine.ts`) y pruebas | Fallback multi-protocolo con adaptadores mock, respeto de `AbortSignal` y redacción de errores. |
| **Fase 6** | Auditoría de gobernanza e integración L2 | Aprobación en `npm run audit:arch`, `verify-p2p-transport.mjs` y paridad con `adapter-sockets-web` / `adapter-sockets-node`. |

---

## 7. Invariantes de Verificación y Seguridad

1. `npm run audit:arch` confirma **0 importaciones externas**, **0 módulos `node:*`** y **0 importaciones cruzadas de Nivel 1**.
2. Cero llamadas a `Date.now()`, `new Date()` o `Math.random()` dentro de `src/`.
3. Toda trama corrupta, truncada o fuera de límite retorna `Result.err` sin lanzar excepciones.
4. Ningún secreto, token JWT/Bearer, PEM o clave en claro aparece en mensajes de `TransportError`.
