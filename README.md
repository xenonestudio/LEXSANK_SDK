<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# LEXSANK_SDK (`v0.2.0`)

**SDK Multiplataforma de Grado Industrial** para arquitectura de dominio pura, persistencia transaccional multi-motor, transporte multiplexado P2P/sockets, observabilidad de ruta crítica, auditoría criptográfica inmutable y sistema de diseño reactivo/cinemático (Web & Android).

---

## Arquitectura por Capas

`LEXSANK_SDK v0.2.0` impone aislamiento unidireccional estricto verificado automáticamente en cada build (`npm run audit:arch`):

```mermaid
flowchart TD
    L2["Nivel 2 — Adaptadores y Puentes (packages/adapters/* — 6 paquetes)\npersistence | sockets-web | sockets-node | app-shell | pqc-node | custody-adaptive"]
    L1["Nivel 1 — Dominios Puros (packages/level-1/* — 14 paquetes)\nauth | rbac | profile | currency | relations | address | telemetry\nnotifications | layout | identity-media | face-mapping | transport | p2p | audit"]
    L0["Nivel 0 — Núcleo Fundacional (packages/level-0/* — 6 paquetes, 0 deps externas)\ncore-canonical | core-time | core-kernel | core-crypto | core-patterns | core-resilience"]

    L2 --> L1
    L2 --> L0
    L1 --> L0
```

### Reglas Inviolables
- **Cero dependencias externas** en `packages/level-0/*` y `packages/level-1/*` (solo ECMAScript 2022+ y estándares web: `WebCrypto`, `AbortSignal`, `TextEncoder`, `DataView`).
- **Sin acoplamiento cruzado entre paquetes hermanos de Nivel 1** (la integración entre dominios ocurre mediante puertos/eventos o puentes en Nivel 2 como `@lexsank/app-shell`).
- **Errores explícitos (`Result<T, E>`):** ninguna operación de dominio lanza excepciones no controladas.
- **Determinismo temporal (`ClockProvider` / `BoundedHlcClock`):** prohibido invocar `Date.now()` o `new Date()` directamente fuera de `@lexsank/core-time`.
- **Privacidad por defecto (`redactObject`):** sanitización recursiva de secretos, PII, tokens JWT/Bearer/PEM y bloqueo de `__proto__`/`constructor`/`prototype`.

---

## Inventario de Paquetes (`26` paquetes v0.2.0 + Design System)

### Nivel 0 — Núcleo Fundacional (`packages/level-0/*`)
| Paquete | Responsabilidad |
| :--- | :--- |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals` (con `Date`, `Uint8Array`, ciclos), `redactObject` (Pattern Scanner JWT/Bearer/PEM + anti-`__proto__`). |
| `@lexsank/core-time` | `ClockProvider`, `SystemClock`, `ManualClock`, `MonotonicTelemetryClock`, `BoundedHlcClock` (`maxDriftMs`), `createIdGenerator`. |
| `@lexsank/core-kernel` | `Result<T, E>` (`ok`/`err`), `ExecutionContext` (`tenantId`, `correlationId`, `signal`, `clearance?: SecurityLabel`), `SECURITY_LEVEL`, `KernelError`, `createEventEnvelope`. |
| `@lexsank/core-crypto` | `digestHex`, `timingSafeEqualHex`/`Bytes`, `safeRandomBytes` (anti-`RDSEED Silent Failure`), `zeroize`/`zeroizeBytes`, `LruTtlCache`, `WebCryptoHmacService`, `Ed25519`, puertos PQC (`HybridKemProvider`, `HybridSignatureProvider`) y custodia (`KeyCustodyProvider`, `SecureCustodyProvider`). |
| `@lexsank/core-patterns` | `matchesPattern` y `PatternIndex<T>` memoizados (anti-ReDoS) con comodines `*` y `**`. |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `OutboxRelay` acotado, `SlidingWindowRateLimiter`. |

### Nivel 1 — Dominios Puros (`packages/level-1/*`)
| Paquete | Responsabilidad |
| :--- | :--- |
| `@lexsank/core-auth` | `AesGcmCredentialVault` (IV 96-bit + AAD), `SessionVerifier`, `AdaptiveTrustEvaluator` (CARTA `0–100`), `HardwareAuthService` opcional (`Passkey`/`TPM`/`YubiKey` con challenge binding, anti-replay y detección de clonación `signCount`). |
| `@lexsank/core-rbac` | `RolePermissionRegistry` (`PatternIndex`), `CachedAbacEvaluator`, `MlsCompartmentRegistry` y `MlsPolicyEngine` (Bell-LaPadula O(1) por bitmask + `declassify()`). |
| `@lexsank/core-profile` | `ProfileAggregate`, `applyProfilePatch` (*no-op* vía `canonicalEquals`), `projectPublicProfile`. |
| `@lexsank/core-currency` | Aritmética exacta ISO 4217 en `BigInt` (`addMoney`, `subtractMoney`, `allocateMoney` Largest Remainder, `convertMoney`), `ExchangeRateProvider`. |
| `@lexsank/core-relations` | `findDuplicateEdges` ($O(E)$ por buckets) y `validateRelationGraph` (`maxDepth = 64` + ruta exacta de ciclos). |
| `@lexsank/core-address` | `normalizeAddress`, `computeAddressHash` (`SHA-256`), `GeocodingGateway` con idempotencia. |
| `@lexsank/core-telemetry` | `W3CTraceContextPropagator` (texto + binario 26B), `withSpan`, `LockFreeRingBuffer`, `HdrHistogram` (`< 0.78%` error), `MetricsCollector` (Cardinality Guard), `OtlpBatchExporter`. |
| `@lexsank/core-notifications` | `TopicSubscriptionIndex`, `WebhookPayloadSigner` (`HMAC-SHA256`), `NotificationDispatcher` (`OutboxRelay`). |
| `@lexsank/core-layout` | `normalizeLayoutTree` (`maxDepth = 64` + anti-ciclos) y `computeLayoutTreeHash` (`SHA-256`). |
| `@lexsank/core-identity-media` | `MediaAssetDescriptor`, `EntityMediaLink`, `computeLineageHash` (`SHA-256`), `MediaAclEvaluator`. |
| `@lexsank/core-face-mapping` | `computeTemplateFingerprintSha256`, `TemporalFaceTracker` (IoU), `LivenessVerifier` (anti-deepfake), `verifyModelArtifactIntegrity`, `InferenceGovernanceRouter` con cuotas anti-LLMjacking. |
| `@lexsank/core-transport` | Frame binario `"LXSK"` (`Codec 0x01`/`0x02`), framing multiplexado 18B (`0x4C53`), `MultiplexedChannelScheduler` (DWRR + créditos), `FrameReassembler`, `StreamFrameAccumulator`, `MultiplexedSessionDriver` y `TrafficShaper` opt-in (`standard` / `padded` / `constant-rate`). |
| `@lexsank/core-p2p` | `HybridLogicalClock`, `P2pChannelSession` (anti-replay + `maxPeers` LRU), `MultisigReceiptBuilder`, `OptimisticAuditVerifier`, `DdilOutboxQueue` (*store-and-forward*), `computeMissingDeltas` y `BftQuorumEngine` (quórum $2f+1$ + anti-*equivocation*). |
| `@lexsank/core-audit` | `ImmutableAuditLedger` (Hash Chain `SHA-256` + `AuditDualSigner` `HMAC-SHA256`, `Ed25519` y `ML-DSA-65` PQC con protección anti-downgrade). |

### Nivel 2 — Adaptadores y Puentes (`packages/adapters/*`)
| Paquete | Responsabilidad |
| :--- | :--- |
| `@lexsank/adapter-persistence` | Conectores estructurales SQLite (`node:sqlite` WAL + mutex FIFO), PostgreSQL (`pg` + `SKIP LOCKED`) y MySQL (`mysql2`), `SAVEPOINT`, `SqlMigrationRunner` (drift SHA-256), `DatabaseOrchestrator`, `OutboxWorker`, `withSqlTelemetry` y `checkPersistenceHealth`. |
| `@lexsank/adapter-sockets-web` | `WebSocketMultiplexedDriver` (`arraybuffer` + `bufferedAmount` backpressure) y `WebRtcDataChannelDriver` (dual `dc-reliable` + `dc-unreliable`). |
| `@lexsank/adapter-sockets-node` | `NodeStreamMultiplexedDriver` (`net.Socket`/`tls.TLSSocket` con `StreamFrameAccumulator` + `'drain'`) y `NodeWebSocketMultiplexedDriver`. |
| `@lexsank/app-shell` | `TelemetryAuditBridge` conectando `@lexsank/core-telemetry` con `@lexsank/core-audit` sin acoplamiento en Nivel 1. |
| `@lexsank/adapter-pqc-node` | Criptografía Post-Cuántica híbrida nativa Node 24+ (`X25519+ML-KEM-768`, `Ed25519+ML-DSA-65`), `SoftwareHsmCustodyAdapter` y `createNodeHardwareSignatureVerifier` (SPKI `KeyObject` cacheado en `LruTtlCache`). |
| `@lexsank/adapter-custody-adaptive` | Custodia adaptativa por perfil de hosting (`tee-enclave` HTTPS/nonce → crate nativo Rust `napi-rs` con `zeroize`+`mlock`/`VirtualLock` → fallback automático `software-node` en cPanel/Serverless). |

### Sistema de Diseño Multiplataforma (`packages/core-*`, `packages/platform-*`)
- `core-tokens` (OKLCH → CSS `@theme` y Kotlin), `core-bus` (`ReactiveBus`, FSM), `core-kinematics` (resortes analíticos, FLIP), `core-a11y` (`RovingTabindex`, `FocusTrapStack`), `platform-web` (React 19 + Tailwind v4) y `platform-android` (Jetpack Compose 1.13 + Skia).

---

## Inicio Rápido y Verificación

**Requisitos:** Node.js `>= 24.0.0` (para `node:sqlite`, WebCrypto `Ed25519` y PQC nativo `ML-KEM-768`/`ML-DSA-65`), npm `>= 10`.

```bash
# 1. Instalar dependencias y enlazar workspaces
npm install

# 2. Compilar los 26 paquetes de LEXSANK_SDK v0.2.0 (tsc -b incremental)
npm run build:v020

# 3. Ejecutar gobernanza, 53 pruebas, verificación formal y fuzzing determinista
npm run verify:all

# 4. Generar SBOM reproducible CycloneDX 1.5
npm run sbom
```

### Suites Incluidas en `npm run verify:all`
- `scripts/audit-governance.mjs` — Verifica fronteras de capa, cero `any`, parametrización SQL y cabeceras en los **26 paquetes**.
- `scripts/tests/verify-v020.mjs` — **13/13** pruebas de contratos base y dominios.
- `scripts/tests/stress-chaos-security-v020.mjs` — **8/8** escenarios de saturación (20k ops), fuerza bruta, caos, datos corruptos, inyección y amenazas IA/CPU/GPU 2024–2026.
- `scripts/tests/verify-persistence.mjs` — **9/9** pruebas multi-motor (SQLite real `:memory:`, PostgreSQL, MySQL, `SAVEPOINT`, `OutboxWorker` HMAC, migraciones y telemetría SQL).
- `scripts/tests/verify-p2p-transport.mjs` — **5/5** pruebas de frames `"LXSK"`/`0x4C53`, DWRR, backpressure, P2P multisig y **TCP loopback real (`node:net`)**.
- `scripts/tests/verify-telemetry-audit.mjs` — **5/5** pruebas de W3C Trace Context (texto + 26B), `HdrHistogram`, `OtlpBatchExporter`, `ImmutableAuditLedger` (`HMAC` + `Ed25519`) y `TelemetryAuditBridge`.
- `scripts/tests/verify-pqc.mjs` — **4/4** pruebas PQC (`X25519+ML-KEM-768`, `Ed25519+ML-DSA-65`, `ImmutableAuditLedger` anti-downgrade y `SoftwareHsmCustodyAdapter`).
- `scripts/tests/verify-custody-adaptive.mjs` — **4/4** pruebas de custodia adaptativa (`detectHostingProfile`, fallback `software-node`, enclave TEE simulado con nonce/attestation y bloqueo HTTP inseguro).
- `scripts/tests/verify-mls-hw-auth.mjs` — **2/2** pruebas de MAC/MLS O(1) (`canRead`/`canWrite`/`declassify`) y autenticación hardware opcional (`Passkey`/`YubiKey` con challenge binding y anti-clonación).
- `scripts/tests/verify-tactical-resilience.mjs` — **3/3** pruebas de `DdilOutboxQueue`, `computeMissingDeltas`, `BftQuorumEngine` (anti-*equivocation*) y `TrafficShaper`.
- `tooling/formal/verify-invariants.mjs` — Verificación formal exhaustiva (`mlsStates=1600`, `bftStatePairs=1280`, `violations=0`) + especificación [bft_mls_invariants.tla](tooling/formal/bft_mls_invariants.tla).
- `tooling/fuzz/run-fuzz.mjs` — Fuzzing determinista (`4` targets x `2,500` iteraciones, `0` excepciones no controladas).

### Suites Avanzadas de Carga, *Break-It* y Base de Datos Viva
| Comando | Alcance | Resultados Empíricos Verificados |
| :--- | :--- | :--- |
| `npm run bench:v020` | 5 microbenchmarks HDR + *Soak Test* 10k ciclos (`--expose-gc`) | `LockFreeRingBuffer + HdrHistogram`: **3.0M–3.4M ops/s** (`p99 = 1 µs`); `Mux18B + Reassembler`: **85.9k–87.5k ops/s** (`p99 = 38–49 µs`); `heapDelta = +27.34 KB` |
| `npm run test:overload` | Saturación extrema (100k cachés/colas, 250k telemetría, 10k frames Mux, 20k reglas Trie, 1k Audit dual-sig) | **5/5** escenarios OK; `heapDelta = +994.32 KB` |
| `npm run test:heavy` | Carga pesada (1M muestras, ~50 MiB Mux 18B, 5k comandos BD + Outbox HMAC, 5k AES-GCM + 2.5k Ed25519) | **4/4** etapas OK (`1M` muestras en **31.69 ms**, `48.83 MiB` Mux en **952.98 ms**, `5k` BD en **2.78 s**); `heapDelta = +1,332.8 KB` |
| `npm run test:sim:1m` | Simulación de **1,000,000** de conexiones aleatorias (70% liviana, 15% pesada, 10% obsesiva, 5% errores humanos/corruptos) | **1,000,000** conns en **17.38 s** (**57,538 conn/s**, `p50 = 8 µs`, `p99 = 84 µs`, `heapDelta = -525.17 KB`) |
| `npm run test:integration:scale` | Integración E2E multi-motor + **1,200 usuarios** en SQLite real + **6** casos de datos corruptos/fallos | **4/4** OK (`1,200/1,200` usuarios + Outbox HMAC entregados, `p95 = 3,168 µs`) |
| `node --expose-gc ./scripts/tests/break-it-v020.mjs` | Sondas *Break-It* (15,000 niveles `canonicalJson`/`Equals`, 50k parciales 1B, ReDoS `*:**`, 5k `Ed25519` paralelos, 32 MiB OTLP) | **7/7** sondas superadas sin `RangeError` ni DoS (`50k` parciales en **122.7 ms**) |
| `npm run test:soak:10m` | Prueba sostenida multi-núcleo rotativa (4 workers CPU) | **4,082,211 ops** en **480 s** (`0` errores inesperados, `maxHeap = 92.92 MB`) |
| `node --expose-gc ./scripts/tests/load-dynamic-military-grade.mjs` | Carga dinámica E2E de todos los módulos avanzados (MLS, PQC, Custodia, CARTA+HW Auth, BFT, DDIL, TrafficShaper y caos) | **PASS** en **689.67 ms** (`100k` MLS, `150` PQC KEM **P95 = 1.29 ms**, `300` Passkey/YubiKey **P95 = 0.317 ms**, `50/50` BFT, `heapDelta = +1.54 MB`) |
| `npm run test:db:live` | Integración viva contra **PostgreSQL 16** y **MySQL 8.0** (`docker-compose.test.yml` o GitHub Actions) | Valida `PERSISTENCE_DDL`, concurrencia `FOR UPDATE SKIP LOCKED`, idempotencia y `checkPersistenceHealth` |

### Cadena de Suministro y CI/CD (SLSA)
- Workflow [`.github/workflows/ci-slsa.yml`](.github/workflows/ci-slsa.yml): ejecuta `npm ci --ignore-scripts`, `build:v020`, `verify:all`, `npm audit --audit-level=high`, genera el SBOM CycloneDX 1.5 (`npm run sbom`) y firma procedencia de compilación vía OIDC (`actions/attest-build-provenance@v2`).

---

## Documentación Técnica
- [Arquitectura y Funcionamiento Completo](docs/ARQUITECTURA_Y_FUNCIONAMIENTO_COMPLETO.md)
- [Informe de Auditoría y Seguridad v0.2.0](docs/INFORME_AUDITORIA_SDK_V020.md)
- [Etapas de Diseño (`docs/stages/`)](docs/stages/)
- [Especificaciones del Design System (`docs/specs/`)](docs/specs/)

---

**Autor:** LexSank (`lexsank@lexsank.xyz` — http://lexsank.xyz)
