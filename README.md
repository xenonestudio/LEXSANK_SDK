<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-30 -->

# LEXSANK_SDK (`v0.3.1` · `HEAD` 67 paquetes SDK)

**SDK Multiplataforma Modular de Grado Industrial** para arquitectura de dominio pura, persistencia transaccional multi-motor, transporte multiplexado P2P/sockets, seguridad defensiva, observabilidad, conectividad de IA resiliente y sistema de diseño reactivo/cinemático (Web & Android).

- **Tags publicados:** `v0.3.1`, `v0.3.0` (`HEAD` incluye +4 paquetes Nivel 1 posteriores a `v0.3.1`)
- **Paquetes del SDK:** **`67` paquetes aislados** (`6` `level-0` + `45` `level-1` + `16` `adapters`) + `6` paquetes de Design System
- **Vulnerabilidades (`npm audit`):** `0`
- **Aislamiento verificado:** `staticViolations=0 | standalone=67/67 | combos=6/6`
- **SBOM CycloneDX:** `73` componentes (`.antigravity/sbom.cdx.json`)

---

## Arquitectura por Capas

`LEXSANK_SDK` impone aislamiento unidireccional estricto verificado automáticamente por `audit-governance.mjs` y `verify-isolation-matrix.mjs`:

```mermaid
flowchart TD
    L2["Nivel 2 — Adaptadores y Puentes (packages/adapters/* — 16 paquetes)\npersistence | sockets-web | sockets-node | app-shell | pqc-node | custody-adaptive\ngpu-webgpu | telemetry-otlp-http | storage-indexeddb | ai-gemini | ai-ollama\nai-openai-compat | http-health | webhook-hmac | http-client | secrets-env"]
    L1["Nivel 1 — Dominios Puros (packages/level-1/* — 45 paquetes)\n0 deps externas | 0 imports node:* | sin acoplamiento horizontal"]
    L0["Nivel 0 — Núcleo Fundacional (packages/level-0/* — 6 paquetes)\ncore-canonical | core-time | core-kernel | core-crypto | core-patterns | core-resilience"]

    L2 --> L1
    L2 --> L0
    L1 --> L0
```

### Reglas Inviolables
- **Cero dependencias externas y cero `node:*`** en `packages/level-0/*` y `packages/level-1/*`.
- **Sin acoplamiento cruzado entre paquetes hermanos de Nivel 1** (la integración ocurre en `packages/adapters/*`).
- **Errores explícitos (`Result<T, E>`):** ninguna operación de dominio lanza excepciones no controladas.
- **Determinismo temporal (`ClockProvider` / `BoundedHlcClock`):** prohibido invocar `Date.now()` / `new Date()` fuera de `@lexsank/core-time`.
- **Privacidad y anti-inyección por defecto:** `redactObject` (JWT/Bearer/PEM/PCI/HIPAA/FERPA), `safeJsonReviver` (anti-`__proto__`/`constructor`/`prototype`), `compareLex` (orden independiente del locale) y `timingSafeEqualHex`.

---

## Catálogo de Paquetes (`67` paquetes SDK)

### Nivel 0 — Núcleo Fundacional (`6` paquetes)
| Paquete | Responsabilidad |
| :--- | :--- |
| `@lexsank/core-canonical` | `canonicalJson` (con cota `MAX_CANONICAL_DEPTH = 128`), `canonicalEquals`, `redactObject` (PCI/HIPAA/FERPA/JWT/Bearer/PEM), `scanAndRedactString`, `safeJsonReviver`, `compareLex`. |
| `@lexsank/core-time` | `ClockProvider`, `SystemClock`, `ManualClock`, `FixedClock`, `MonotonicTelemetryClock`, `BoundedHlcClock`, `createIdGenerator`. |
| `@lexsank/core-kernel` | `Result<T, E>`, `ExecutionContext`, `assertActiveContext`, `KernelError`, `createEventEnvelope`. |
| `@lexsank/core-crypto` | `digestHex`, `hashBounded`, `encryptAesGcm`/`decryptAesGcm`, `deriveHkdfSha256`, `timingSafeEqualHex`/`Bytes`, `safeRandomBytes`, `zeroizeBytes`, `LruTtlCache`, `DEFAULT_CRYPTO_BOUNDS`. |
| `@lexsank/core-patterns` | `matchesPattern` y `PatternIndex<T>` memoizados (anti-ReDoS) con comodines `*` y `**`. |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `OutboxRelay`, `SlidingWindowRateLimiter`. |

### Nivel 1 — Dominios Puros (`45` paquetes)
- **Identidad, acceso y seguridad (14):** `core-auth`, `core-rbac`, `core-access`, `core-policy`, `core-policy-invariant`, `core-control-plane`, `core-security`, `core-audit`, `core-safety` (`v0.3.0`: `assertSafetyBudget`, `SafetyGuardrailEngine`, `SafetyKillSwitch`), `core-identity`, `core-signatures`, `core-profile`, `core-identity-media`, `core-face-mapping`.
- **Datos, esquemas, config e i18n (10):** `core-schema`, `core-transformation`, `core-store`, `core-memory`, `core-relations`, `core-config`, `core-currency`, `core-address`, `core-i18n` (`v0.3.0`), `core-feature-flags` (`v0.3.0`).
- **Sincronización, transporte, red y grafos (6):** `core-sync`, `core-transport`, `core-net` (`v0.3.0`: `computeDeterministicJitterBackoff`, `HostPacingGuard`, `NetProtocolMultiplexer`), `core-p2p`, `core-coordination`, `core-graph`.
- **Ejecución, resiliencia, observabilidad y testing (8):** `core-resilience-runtime` (`BackpressureController` con compactación amortizada), `core-scheduler` (`DeterministicJobQueue` con binary min-heap), `core-worker`, `core-observability` (`ObservabilityEventRouter` por lotes), `core-telemetry`, `core-stream`, `core-notifications`, `core-testing` (`v0.3.0`: `SeededPrng`, `TestSuiteRunner`, `runPropertyCheck`).
- **IA, evaluación, hardware y optimización (7):** `core-ai` (`PromptRegistry`, `ModelOrchestrator`, `SafeToolRunner`, `ModelProviderPort`), `core-intelligence`, `core-eval`, `core-layout`, `core-hardware`, `core-gpu` (`v0.3.0`: `VramBudgetManager`, `GpuComputeScheduler`, `CpuFallbackPort`), `core-opt` (`FixedBufferPool`, `evaluateDegradationPlan`).

### Nivel 2 — Adaptadores y Puentes (`16` paquetes)
| Grupo | Paquetes |
| :--- | :--- |
| **Persistencia y almacenamiento** | `@lexsank/adapter-persistence` (SQLite/PG/MySQL), `@lexsank/adapter-storage-indexeddb` (aislamiento `tenantId:namespace:key`). |
| **Red, sockets y HTTP** | `@lexsank/adapter-sockets-web`, `@lexsank/adapter-sockets-node`, `@lexsank/adapter-http-client` (coalescing `GET`, `Idempotency-Key`, pacing), `@lexsank/adapter-http-health` (`/api/v1/health` y `/api/v1/telemetry`), `@lexsank/adapter-webhook-hmac` (HMAC-SHA256 + anti-replay). |
| **IA (conectividad resiliente)** | `@lexsank/adapter-ai-gemini` (`x-goog-api-key` + HTTPS), `@lexsank/adapter-ai-ollama` (local/HTTPS), `@lexsank/adapter-ai-openai-compat` (OpenAI/OpenRouter/Groq/vLLM/LM Studio). |
| **Seguridad, custodia y cripto** | `@lexsank/adapter-pqc-node` (`ML-KEM-768`/`ML-DSA-65`), `@lexsank/adapter-custody-adaptive` (TEE/Rust/fallback Node), `@lexsank/adapter-secrets-env` (leases TTL + zeroizado). |
| **Observabilidad, GPU y puentes** | `@lexsank/adapter-telemetry-otlp-http`, `@lexsank/adapter-gpu-webgpu`, `@lexsank/app-shell`. |

### Sistema de Diseño Multiplataforma
- `packages/core-tokens` (OKLCH → CSS `@theme` y Kotlin), `core-bus`, `core-kinematics`, `core-a11y`, `platform-web` (React 19 + Tailwind v4) y `platform-android` (Jetpack Compose + Skia).

---

## Inicio Rápido y Verificación

**Requisitos:** Node.js `>= 24.0.0`, npm `>= 10`.

```bash
# Instalar dependencias y enlazar workspaces
npm install --ignore-scripts

# Compilar los 67 paquetes (tsc -b incremental)
npm run build:v020

# Typecheck global
npm run typecheck

# Suites funcionales + invariantes formales + fuzzing
npm run verify:all

# Pipeline completo de CI (funcional + estrés + ruptura + aislamiento 67/67 + industrial + HA + compliance + KAT/PoR + ASVS)
npm run verify:full

# Ejecución unificada + soak continuo en intervalos aleatorios + reporte .md (5 min por defecto)
npm run verify:report
# En PowerShell para 10 minutos:
# $env:DURATION_MINUTES=10; npm run verify:report

# Benchmark real TCP/WS en loopback (127.0.0.1) con --expose-gc
npm run bench:sockets:gc

# Generar SBOM CycloneDX (73 componentes)
npm run sbom
```

### Suites especializadas individuales
- `npm run verify:industrial` — bypass/mutación (SQLi/XSS/CmdI/Path Traversal), property-based, spike/L7, DR/RTO, WCET y cadena de suministro.
- `npm run verify:ha` — bit-flip/SEU, envejecimiento/Y2038, *deterministic replay*, formato auto-descriptivo, degradación térmica/batería y *air-gap*.
- `npm run verify:compliance` — zeroización lógica, guardia CDS (*high → low*), quórum dual *human-in-the-loop* y regeneración de matriz de trazabilidad.
- `npm run verify:kat` — vectores oficiales **NIST SHA-256**, **RFC 5869 HKDF**, **AES-256-GCM** y **Merkle Proof of Reserves (PoR)**.
- `npm run verify:asvs` — cero secretos hardcoded, cero `http://` runtime, redacción PCI/HIPAA/FERPA, ASVS V5 y artefactos HECVAT/SOC 2/ISO 27001.

---

## Integración Continua (GitHub Actions)
- [`.github/workflows/ci-slsa.yml`](.github/workflows/ci-slsa.yml): `npm ci --ignore-scripts`, `build:v020`, `verify:full`, `npm audit --audit-level=high`, SBOM y atestación SLSA.
- [`.github/workflows/sast-codeql.yml`](.github/workflows/sast-codeql.yml): análisis estático SAST CodeQL (`javascript-typescript`, `security-extended`).

---

## Documentación e Índices
- [`STRUCTURE.md`](STRUCTURE.md) — índice vivo regenerable con `node ./scripts/gen-structure.mjs`.
- [`BITACORA.md`](BITACORA.md) — historial técnico de decisiones, commits y releases.
- [`README.txt`](README.txt) — manual operativo resumido en español.
- [`docs/REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md`](docs/REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md) — traza temporal del soak continuo de 5 min (`2,985,676 ops`, `0` errores, heap `5.79 → 6.02 MB`).
- [`docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md`](docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md) — trazabilidad paquete ↔ verificación (`67` paquetes).
- [`docs/MAPA_ESTANDARES_Y_ALCANCE_v0.3.0.md`](docs/MAPA_ESTANDARES_Y_ALCANCE_v0.3.0.md) — evidencia técnica y alcance honesto frente a estándares (`ISO/IEC 25010/29119/27001/27701`, `SOC 2`, `PCI-DSS`, `HECVAT`, `CCSS/PoR`, `ISA/IEC 62443`, `FIPS 140-3`, `Common Criteria`).
- [`tooling/benchmarks/LEXSANK_SDK_Colab_T4_Benchmark.ipynb`](tooling/benchmarks/LEXSANK_SDK_Colab_T4_Benchmark.ipynb) — notebook autocontenido para Google Colab (T4 GPU / Linux).

---

*Desarrollado por **LexSank** (`lexsank@lexsank.xyz` · http://lexsank.xyz).*
