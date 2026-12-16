<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Etapa 02 — Nivel 0 Núcleo (`LEXSANK_SDK v0.2.0`)

**Proyecto:** `LEXSANK_SDK` (`c:\www\LEXSANK_SDK`)  
**Versión objetivo:** `0.2.0`  
**Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

## 1. Reglas Invariables de Nivel 0
1. Cero dependencias externas (solo ECMAScript 2022+ y WebCrypto / AbortSignal / TextEncoder).
2. Aislamiento unidireccional: sin importaciones de Nivel 1.
3. Inmutabilidad (`readonly`) y determinismo.
4. Manejo explícito de errores con `Result<T, E>`.

## 2. Módulos
- `@lexsank/core-kernel`: `Result<T, E>`, `ok`, `err`, `ExecutionContext`, `KernelError`, `createEventEnvelope`.
- `@lexsank/core-canonical`: `canonicalJson`, `canonicalEquals`, `redactObject` (con `WeakSet` para ciclos).
- `@lexsank/core-crypto`: `digestHex`, `timingSafeEqualBytes`, `timingSafeEqualHex`, `LruTtlCache`, `CachedHmacSigner`, `WebCryptoHmacService`.
- `@lexsank/core-patterns`: `matchesPattern`, `PatternIndex<T>`.
- `@lexsank/core-resilience`: `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `OutboxRelay`.
- `@lexsank/core-time`: `ClockProvider`, `SystemClock`, `FixedClock`, `ManualClock`, `MonotonicTelemetryClock`, `defaultIdGenerator`.
