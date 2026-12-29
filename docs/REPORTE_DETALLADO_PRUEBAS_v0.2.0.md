<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Reporte Detallado de Pruebas — LEXSANK_SDK v0.2.0

**Fecha:** 2026-12-29  
**Repositorio:** `xenonestudio/LEXSANK_SDK` (rama `main`, HEAD `d31a31d`)  
**Alcance:** 47 paquetes (`6` `level-0`, `35` `level-1`, `6` `adapters`), compilación global, auditoría de dependencias, verificación formal, fuzzing determinista, pruebas de carga extrema / soak / caos / seguridad y matriz de aislamiento + combinaciones.

---

## 1. Resumen global

| Batería | Comando / Script | Estado | Resultado |
| :--- | :--- | :--- | :--- |
| Compilación v0.2.0 | `npm run build:v020` | PASS | `47` paquetes compilados (`exit 0`) |
| Typecheck global | `npm run typecheck` | PASS | Todos los workspaces (`exit 0`) |
| Auditoría npm | `npm audit --audit-level=low` | PASS | `0` vulnerabilidades |
| Gobernanza arquitectónica | `scripts/audit-governance.mjs` | PASS | `47 packages checked \| violations=0` |
| Suites funcionales (`verify:all`) | `30` scripts de prueba | PASS | `100%` aprobados |
| Invariantes formales | `tooling/formal/verify-invariants.mjs` | PASS | `mlsStates=1600, bftStatePairs=1280, violations=0` |
| Fuzzing determinista | `tooling/fuzz/run-fuzz.mjs` | PASS | `4 targets x 2500 iterations passed` (`seed=0x20261216`) |
| Carga extrema, soak, caos y red-team | `scripts/tests/stress-redteam-hardening.mjs` | PASS | **`16 / 16 PASS`** (`6401.56 ms`) |
| Aislamiento y combinaciones | `scripts/tests/verify-isolation-matrix.mjs` | PASS | **`47 / 47 standalone`**, **`0` violaciones**, **`6 / 6 combos`** |
| SBOM CycloneDX | `npm run sbom` | PASS | `.antigravity/sbom.cdx.json` (`components=53`) |

---

## 2. Suites funcionales (`npm run verify:all`)

| Suite | Resultado | Cobertura principal |
| :--- | :--- | :--- |
| `audit-governance.mjs` | `47 packages \| violations=0` | Pureza de capas, cero deps prohibidas |
| `verify-v020.mjs` | `13/13 PASS` | Contratos base `level-0` / `level-1` |
| `stress-chaos-security-v020.mjs` | `8/8 PASS` | Saturación 20k (`1580.48 ms`), lookup 5k (`0.31 ms`), aristas duplicadas 5k (`30.32 ms`), ReDoS (`0.07 ms`) |
| `verify-persistence.mjs` | `9/9 PASS` | SQLite WAL, migraciones y snapshots (emite `ExperimentalWarning: SQLite`) |
| `verify-p2p-transport.mjs` | `5/5 PASS` | Mensajería P2P y framing binario |
| `verify-transport-extensions.mjs` | `2/2 PASS` | `EncryptedChannel` AES-256-GCM, AAD, anti-replay, zeroize, `TransportRouter` |
| `verify-telemetry-audit.mjs` | `5/5 PASS` | Trazas, métricas y cadena de auditoría |
| `verify-pqc.mjs` | `4/4 PASS` | KEM (`100` handshakes en `141.16 ms`, `708/s`), ML-DSA (`100` sign/verify en `308.71 ms`, `324/s`) |
| `verify-custody-adaptive.mjs` | `4/4 PASS` | Custodia adaptativa y políticas de clave |
| `verify-mls-hw-auth.mjs` | `2/2 PASS` | MLS y autenticación hardware |
| `verify-tactical-resilience.mjs` | `3/3 PASS` | Resiliencia táctica offline/degradada |
| `verify-nexus-v020.mjs` | `10/10 PASS` | Integración transversal Nexus v0.2.0 |
| `verify-resilience-runtime.mjs` | `7/7 PASS` | `CircuitBreaker`, `FlowController`, `Backpressure`, `RetryOrchestrator`, `RateLimiter`, pipeline E2E |
| `verify-observability.mjs` | `4/4 PASS` | W3C `traceparent`/`tracestate`, `CausalTracer` HLC, `CausalMetricsEngine`, `ObservabilityEventRouter` |
| `verify-sync-contracts.mjs` | `3/3 PASS` | `VersionVector`, `ConflictResolver`, `FencingTokenGuard`, OCC, `SyncEngine` |
| `verify-ai-runtime.mjs` | `4/4 PASS` | `PromptRegistry`, `ModelOrchestrator`, `collectStream`, `SafeToolRunner` |
| `verify-scheduler.mjs` | `3/3 PASS` | Prioridad/FIFO determinista, redacción PII, idempotencia por tenant, DLQ, leases, saturación |
| `verify-config.mjs` | `3/3 PASS` | `resolveEnvironment`, `mergeConfigLayers`, anti-proto, `loadConfig`, `deepFreeze` |
| `verify-worker.mjs` | `2/2 PASS` | Ciclo de vida FSM, allowlist de capacidades, idempotencia, límites de payload y ciclos |
| `verify-schema.mjs` | `3/3 PASS` | Validación, `unknownFields`, anti-proto, serialización canónica y migraciones BFS |
| `verify-access.mjs` | `2/2 PASS` | RBAC+ABAC deny-overrides, expiración, hash de auditoría, aislamiento cross-tenant |
| `verify-transformation.mjs` | `2/2 PASS` | Pipeline inmutable/determinista, `normalizeValue`, rechazo de ciclos y proto |
| `verify-coordination.mjs` | `3/3 PASS` | `InMemoryLockProvider` + fencing, `TermLeaderElector`, `LightweightConsensus` |
| `verify-graph.mjs` | `2/2 PASS` | `DirectedGraph` DAG topo sort, linaje acotado, detección de ciclos, `AbortSignal` |
| `verify-policy.mjs` | `2/2 PASS` | `compilePolicy` determinista, `evaluatePolicy` concreto y simbólico |
| `verify-crypto-extensions.mjs` | `3/3 PASS` | `hashBounded`, `encryptAesGcm`/`decryptAesGcm` + AAD/tag, `deriveHkdfSha256` |
| `verify-eval.mjs` | `2/2 PASS` | Aritmética/IVA 16%/BCV, sandbox contra globales prohibidos, proto y `maxSteps` |
| `verify-store.mjs` | `1/1 PASS` | `InMemoryCoreStore`: OCC, etag, WAL, outbox, índices secundarios y rollback |
| `verify-stream.mjs` | `2/2 PASS` | Operadores lazy (`map -> filter -> take -> batch`), `StreamMulticast` con aislamiento de fallos |
| `verify-hardware.mjs` | `3/3 PASS` | Selector NPU/video, hotplug `PeripheralRegistry` + redacción `busPath`, gobernanza térmica/batería |
| `verify-opt.mjs` | `2/2 PASS` | `FixedBufferPool` (zeroize + idempotencia) y plan de degradación MCU (ESP32/AVR) |

---

## 3. Batería de carga extrema, desbordamiento, caos y seguridad (`stress-redteam-hardening.mjs`)

**Inicio:** `2026-12-29T16:30:09.560Z` | **Duración total:** `6401.56 ms` | **Resultado:** `16 PASS / 0 FAIL`

### 3.1 Métricas de rendimiento medidas

| Métrica | Valor |
| :--- | :--- |
| `BackpressureController` (1,000,000 ops) | `123.15 ms` (**8,120,106 ops/s**) |
| Evicciones `DROP_OLDEST` controladas | `749,893` (cota `<= 256` respetada) |
| `DeterministicJobQueue` binary heap (50k + 50k) | `139.39 ms` (**717,427 ops/s**) |
| `FixedBufferPool` (100,000 acquire/release) | `20.11 ms` (**4,972,873 ops/s**) |
| `ObservabilityEventRouter` (10,000 eventos) | `200.62 ms` (**49,845 ops/s**) |
| `AES-256-GCM` (2,000 seal/open) | `739.22 ms` (**5,411 ops/s**) |
| Soak continuo `5 s` (`SOAK-01`) | **`32,630,000 ops`** (**6,526,000 ops/s**) |
| Variación de heap tras soak (`heapDelta`) | **`+10.62 MB`** (sin fugas al drenar) |

### 3.2 Detalle por caso de prueba

| ID | Descripción | Estado | Duración |
| :--- | :--- | :--- | :--- |
| `LOAD-01` | `BackpressureController` 1,000,000 `enqueue`/`dequeue` bajo overflow | PASS | `123.72 ms` |
| `LOAD-02` | `DeterministicJobQueue` binary heap 50,000 ops + orden estricto + overflow | PASS | `139.79 ms` |
| `LOAD-03` | `FixedBufferPool` 100,000 ciclos `acquire`/`release` + doble release + zeroize | PASS | `20.67 ms` |
| `LOAD-04` | `ObservabilityEventRouter` 10,000 eventos + `QUEUE_FULL` + aislamiento tenant + fallo suscriptor | PASS | `206.54 ms` |
| `LOAD-05` | `AES-256-GCM` 2,000 ciclos seal/open | PASS | `739.58 ms` |
| `SIZE-01` | Payload `12 MiB` rechazado por `hashBounded` (`CRYPTO_PAYLOAD_TOO_LARGE`) | PASS | `0.74 ms` |
| `SIZE-02` | String `5 MiB` truncado, ciclos `[CIRCULAR]`, profundidad `150` cortada en `[MAX_DEPTH]` | PASS | `13.65 ms` |
| `SIZE-03` | Entradas vacías, `null`, `undefined`, `NaN`, `Infinity`, `Uint8Array(0)` | PASS | `3.89 ms` |
| `CHAOS-01` | `SiemCoffForwarderEngine`: fallo forzado, `AbortSignal` mid-backoff, `CIRCUIT_OPEN` | PASS | `33.43 ms` |
| `CHAOS-02` | `BackpressureController`: productores en espera abortados limpiamente | PASS | `0.79 ms` |
| `SEC-01` | Prototype pollution (`__proto__`, `constructor`, `prototype`) bloqueado en reviver, schema y codec | PASS | `0.58 ms` |
| `SEC-02` | JSON truncado, UTF-8 inválido (`0xff 0xfe 0x80`), 2,000 `[` anidados y `\u0000` rechazados | PASS | `2.93 ms` |
| `SEC-03` | `14/14` vectores de ejecución/escape en sandbox `core-eval` bloqueados | PASS | `1.41 ms` |
| `SEC-04` | `500/500` manipulaciones AES-GCM (`ciphertext`/`IV`/`tag`/`key`/`AAD`) → `0` descifrados | PASS | `104.41 ms` |
| `SEC-05` | `100` pasadas de redacción (PEM/JWT/Bearer/password/apiKey) + bordes `timingSafeEqualHex` | PASS | `4.64 ms` |
| `SOAK-01` | Soak sostenido `5 s` (>1M ops/s objetivo, heap acotado) | PASS | `5000.98 ms` |

---

## 4. Matriz de aislamiento por paquete (`verify-isolation-matrix.mjs`)

- **Violaciones estáticas (`package.json` + imports `src/**/*.ts`):** `0`
- **Importación en subproceso aislado Node ESM (`node --input-type=module`):** **`47 / 47 PASS`**

| Paquete | Capa | Exports | Estado |
| :--- | :--- | ---: | :--- |
| `@lexsank/core-canonical` | `level-0` | 7 | PASS |
| `@lexsank/core-crypto` | `level-0` | 17 | PASS |
| `@lexsank/core-kernel` | `level-0` | 6 | PASS |
| `@lexsank/core-patterns` | `level-0` | 2 | PASS |
| `@lexsank/core-resilience` | `level-0` | 6 | PASS |
| `@lexsank/core-time` | `level-0` | 9 | PASS |
| `@lexsank/core-access` | `level-1` | 7 | PASS |
| `@lexsank/core-address` | `level-1` | 3 | PASS |
| `@lexsank/core-ai` | `level-1` | 22 | PASS |
| `@lexsank/core-audit` | `level-1` | 4 | PASS |
| `@lexsank/core-auth` | `level-1` | 5 | PASS |
| `@lexsank/core-config` | `level-1` | 6 | PASS |
| `@lexsank/core-coordination` | `level-1` | 5 | PASS |
| `@lexsank/core-currency` | `level-1` | 5 | PASS |
| `@lexsank/core-eval` | `level-1` | 6 | PASS |
| `@lexsank/core-face-mapping` | `level-1` | 7 | PASS |
| `@lexsank/core-graph` | `level-1` | 3 | PASS |
| `@lexsank/core-hardware` | `level-1` | 5 | PASS |
| `@lexsank/core-identity-media` | `level-1` | 2 | PASS |
| `@lexsank/core-intelligence` | `level-1` | 12 | PASS |
| `@lexsank/core-layout` | `level-1` | 3 | PASS |
| `@lexsank/core-memory` | `level-1` | 7 | PASS |
| `@lexsank/core-notifications` | `level-1` | 3 | PASS |
| `@lexsank/core-observability` | `level-1` | 13 | PASS |
| `@lexsank/core-opt` | `level-1` | 5 | PASS |
| `@lexsank/core-p2p` | `level-1` | 9 | PASS |
| `@lexsank/core-policy` | `level-1` | 7 | PASS |
| `@lexsank/core-profile` | `level-1` | 2 | PASS |
| `@lexsank/core-rbac` | `level-1` | 6 | PASS |
| `@lexsank/core-relations` | `level-1` | 3 | PASS |
| `@lexsank/core-resilience-runtime` | `level-1` | 9 | PASS |
| `@lexsank/core-scheduler` | `level-1` | 8 | PASS |
| `@lexsank/core-schema` | `level-1` | 9 | PASS |
| `@lexsank/core-security` | `level-1` | 39 | PASS |
| `@lexsank/core-store` | `level-1` | 3 | PASS |
| `@lexsank/core-stream` | `level-1` | 8 | PASS |
| `@lexsank/core-sync` | `level-1` | 34 | PASS |
| `@lexsank/core-telemetry` | `level-1` | 14 | PASS |
| `@lexsank/core-transformation` | `level-1` | 13 | PASS |
| `@lexsank/core-transport` | `level-1` | 43 | PASS |
| `@lexsank/core-worker` | `level-1` | 8 | PASS |
| `@lexsank/adapter-custody-adaptive` | `adapters` | 5 | PASS |
| `@lexsank/adapter-persistence` | `adapters` | 15 | PASS |
| `@lexsank/adapter-pqc-node` | `adapters` | 5 | PASS |
| `@lexsank/adapter-sockets-node` | `adapters` | 2 | PASS |
| `@lexsank/adapter-sockets-web` | `adapters` | 2 | PASS |
| `@lexsank/app-shell` | `adapters` | 1 | PASS |

### Combinaciones inter-módulo verificadas (`6 / 6 PASS`)
1. `core-canonical + core-crypto + core-transport` — PASS
2. `core-schema + core-transformation + core-eval` — PASS
3. `core-resilience-runtime + core-scheduler + core-observability` — PASS
4. `core-policy + core-access + core-audit` — PASS
5. `core-opt + core-hardware + core-stream` — PASS
6. `core-store + core-coordination + core-graph` — PASS

---

## 5. Limitaciones conocidas y próximos pasos recomendados

- Las pruebas de carga fueron **locales en memoria** (sin red TCP/WS real ni tráfico externo). Siguiente paso sugerido: benchmark de sockets reales sobre `@lexsank/adapter-sockets-node` y soak prolongado de 10–30 minutos con `--expose-gc`.
- Integrar `stress-redteam-hardening.mjs` y `verify-isolation-matrix.mjs` en `npm run verify:full`.
- `verify-persistence.mjs` emite `ExperimentalWarning: SQLite` en Node.js (sin fallo funcional).

---

## 6. Validación cruzada en Google Colab (Linux) — 2026-12-29

| Métrica | Windows local | Google Colab (Linux) |
| :--- | ---: | ---: |
| `verify:all` (`47` paquetes, `violations=0`) | PASS | **PASS** |
| `saturation20kMs` | `1,580.48 ms` | **`188.76 ms`** |
| PQC KEM handshakes/s | `708/s` | **`1,144/s`** |
| PQC ML-DSA ops/s | `324/s` | **`410/s`** |
| `BackpressureController` (`1M` ops) | `8,120,106 ops/s` | **`8,116,288 ops/s`** |
| `DeterministicJobQueue` heap (`50k+50k`) | `717,427 ops/s` | **`682,100 ops/s`** |
| `ObservabilityEventRouter` (`10k`) | `49,845 ops/s` | **`152,096 ops/s`** |
| `AES-256-GCM` (`2k` seal/open) | `5,411 ops/s` | **`7,796 ops/s`** |
| `SOAK-01` (`5 s` continuo) | `32.63M ops` (`+10.62 MB`) | **`33.85M ops` (`-2.59 MB`)** |
| `stress-break-limits.mjs` (`10` probes) | PASS | **PASS** (`3` avisos esperados por guarda `Max depth 128` en `canonicalJson`) |
| `verify-isolation-matrix.mjs` | `47/47`, `6/6` | **`47/47`, `6/6`, `0` violaciones** |

---

## 7. Constancia de cierre — v0.2.0

Se deja constancia formal de que **todos los módulos planificados de `LEXSANK_SDK v0.2.0` (`47` paquetes: `6` `level-0`, `35` `level-1` y `6` `adapters`)** fueron desarrollados, integrados, endurecidos, auditados y verificados con suites automatizadas, verificación formal, fuzzing determinista, pruebas de carga extrema, aislamiento estático/runtime y paridad cruzada **Windows + Linux (Google Colab)**.
