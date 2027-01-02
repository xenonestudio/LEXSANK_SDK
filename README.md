<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2027-01-01 -->

# LEXSANK_SDK (`v0.5.0` · `107` paquetes SDK)

**SDK Multiplataforma Modular de Grado Industrial** para arquitectura de dominio pura, persistencia transaccional multi-motor, transporte multiplexado P2P/sockets, seguridad defensiva (PQC/MLS/CARTA), observabilidad, conectividad de IA local y en nube, simulación multiescala, física/crafteo/replay, GPU Raytracing/HDR y sistema de diseño reactivo/cinemático (Web & Android).

- **Tags publicados:** `v0.5.0` (actual), `v0.4.0`, `v0.3.3`, `v0.3.2`, `v0.3.1`, `v0.3.0`
- **Paquetes del SDK:** **`107` paquetes** (`6` `level-0` + `68` `level-1` + `29` `adapters` + `4` `level-3`) + `6` paquetes de Design System
- **App demo E2E:** `apps/nexus-demo` (`npm run demo:nexus`)
- **Vulnerabilidades (`npm audit --audit-level=low`):** `0`
- **Secret Scan (`npm run secret:scan`):** `875` archivos | `findings=0`
- **Gobernanza (`audit-governance.mjs`):** `107 packages checked | violations=0`
- **Aislamiento verificado (`verify-isolation-matrix.mjs`):** `staticViolations=0 | standalone=97/97 | combos=6/6`
- **SBOM CycloneDX:** `109` componentes (`.antigravity/sbom.cdx.json`)

---

## Arquitectura por Capas

`LEXSANK_SDK` impone aislamiento unidireccional estricto verificado automáticamente por `audit-governance.mjs` y `verify-isolation-matrix.mjs`:

```mermaid
flowchart TD
    L3["Nivel 3 — LexSank Nexus (packages/level-3/* — 4 raíces de composición)\nnexus-gpu-orchestrator | nexus-world-runtime | nexus-rpg-runtime | nexus-ai-edge-runtime"]
    L2["Nivel 2 — Adaptadores y Puentes (packages/adapters/* — 26 paquetes)\npersistence | sockets-web | sockets-node | app-shell | pqc-node | custody-adaptive\ngpu-webgpu | gpu-vulkan | gpu-metal | gpu-cuda | telemetry-otlp-http | storage-indexeddb\nai-gemini | ai-ollama | ai-openai-compat | tinyasr | local-slm | local-vlm\nmikrotik | ubiquiti | netflow | gnmi | http-health | webhook-hmac | http-client | secrets-env"]
    L1["Nivel 1 — Dominios Puros (packages/level-1/* — 65 paquetes)\n0 deps externas | 0 imports node:* | sin acoplamiento horizontal"]
    L0["Nivel 0 — Núcleo Fundacional (packages/level-0/* — 6 paquetes)\ncore-canonical | core-time | core-kernel | core-crypto | core-patterns | core-resilience"]

    L3 --> L2
    L3 --> L1
    L2 --> L1
    L2 --> L0
    L1 --> L0
```

### Reglas Inviolables
- **Cero dependencias externas y cero `node:*`** en `packages/level-0/*` y `packages/level-1/*`.
- **Sin acoplamiento cruzado entre paquetes hermanos de Nivel 1** (la composición transversal ocurre exclusivamente en `packages/level-3/*`).
- **TypeScript estricto global (`tsconfig.base.json`):** `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `verbatimModuleSyntax`.
- **Errores explícitos (`Result<T, E>`):** ninguna operación de dominio lanza excepciones no controladas.
- **Determinismo temporal (`ClockProvider` / `BoundedHlcClock`):** prohibido invocar `Date.now()` / `new Date()` fuera de `@lexsank/core-time`.
- **Privacidad y anti-inyección por defecto:** `redactObject` (JWT/Bearer/PEM/PCI/HIPAA/FERPA), `safeJsonReviver`, `isForbiddenKey`, `isPlainObject`, `compareLex` y `timingSafeEqualHex`.

---

## Catálogo de Paquetes (`107` paquetes SDK)

### Nivel 0 — Núcleo Fundacional (`6` paquetes)
| Paquete | Primitivas clave |
| :--- | :--- |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals`, `redactObject`, `scanAndRedactString`, `safeJsonReviver`, `compareLex`, `isForbiddenKey`, `isPlainObject`. |
| `@lexsank/core-time` | `ClockProvider`, `SystemClock`, `ManualClock`, `FixedClock`, `MonotonicTelemetryClock`, `BoundedHlcClock`, `compareHlcStamps`, `formatHlcStamp`, `createIdGenerator`. |
| `@lexsank/core-kernel` | `Result<T, E>`, `ok`/`err`, `ExecutionContext`, `assertActiveContext`, `KernelError`, `createEventEnvelope`. |
| `@lexsank/core-crypto` | `digestHex`, `hashBounded`, `encryptAesGcm`/`decryptAesGcm`, `deriveHkdfSha256`, `timingSafeEqualHex`/`Bytes`, `bytesToHex`/`hexToBytes`, `safeRandomBytes`, `zeroize`, `LruTtlCache`. |
| `@lexsank/core-patterns` | `matchesPattern` y `PatternIndex<T>` (anti-ReDoS) con comodines `*` y `**`. |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep`, `InMemoryIdempotencyStore`, `OutboxRelay`, `SlidingWindowRateLimiter`. |

### Nivel 1 — Dominios Puros (`68` paquetes)
- **Identidad, acceso y seguridad (14):** `core-auth`, `core-rbac`, `core-access`, `core-policy`, `core-policy-invariant`, `core-control-plane`, `core-security`, `core-audit`, `core-safety`, `core-identity`, `core-signatures`, `core-profile`, `core-identity-media`, `core-face-mapping`.
- **Datos, esquemas, config e i18n (10):** `core-schema`, `core-transformation`, `core-store`, `core-memory`, `core-relations`, `core-config`, `core-currency`, `core-address`, `core-i18n`, `core-feature-flags`.
- **Sincronización, transporte, red y grafos (7):** `core-sync`, `core-transport`, `core-net`, `core-net-sync`, `core-p2p`, `core-coordination`, `core-graph`.
- **Ejecución, resiliencia, observabilidad y testing (9):** `core-resilience-runtime`, `core-scheduler`, `core-worker`, `core-observability`, `core-telemetry`, `core-telemetry-diagnostics`, `core-stream`, `core-notifications`, `core-testing`.
- **IA, voz/visión, remoto, hardware y GPU (13):** `core-ai`, `core-intelligence`, `core-eval`, `core-layout`, `core-hardware`, `core-hw-router`, `core-gpu` (con RT BVH `BLAS`/`TLAS` y post-procesado HDR), `core-opt`, `core-asr`, `core-slm`, `core-vlm`, `core-mcp`, `core-ssh`.
- **Simulación multiescala, mundos, narrativa y economía (15):** `core-world-frames`, `core-global-state`, `core-entities-characters`, `core-agent-ai`, `core-vehicles`, `core-weather-atmosphere`, `core-cinematics-camera`, `core-items-economy`, `core-loot-requirements`, `core-quests-progression`, `core-events-achievements`, `core-dialogue-narrative`, `core-physics-fixed`, `core-crafting`, `core-replay`.

### Nivel 2 — Adaptadores y Puentes (`29` paquetes)
- **Persistencia y almacenamiento:** `adapter-persistence`, `adapter-storage-indexeddb`, `adapter-items-sql`, `adapter-quests-store`, `adapter-weather-store`.
- **Red, sockets, HTTP y telemetría de red:** `adapter-sockets-web`, `adapter-sockets-node`, `adapter-http-client`, `adapter-http-health`, `adapter-webhook-hmac`, `adapter-mikrotik`, `adapter-ubiquiti`, `adapter-netflow`, `adapter-gnmi`.
- **IA (nube y local):** `adapter-ai-gemini`, `adapter-ai-ollama`, `adapter-ai-openai-compat`, `adapter-tinyasr`, `adapter-local-slm`, `adapter-local-vlm`.
- **GPU (compute y raytracing):** `adapter-gpu-webgpu`, `adapter-gpu-vulkan`, `adapter-gpu-metal`, `adapter-gpu-cuda`.
- **Seguridad, custodia, observabilidad y shell:** `adapter-pqc-node`, `adapter-custody-adaptive`, `adapter-secrets-env`, `adapter-telemetry-otlp-http`, `app-shell`.

### Nivel 3 — LexSank Nexus (`4` raíces de composición)
- `@lexsank/nexus-gpu-orchestrator`: compone `core-gpu` + `core-hw-router` + adaptadores RT L2 (failover, adaptación térmica, reserva VRAM HDR).
- `@lexsank/nexus-world-runtime`: compone `core-world-frames` + `core-net-sync` + `core-weather-atmosphere` + `core-vehicles` + `core-cinematics-camera` + `core-telemetry-diagnostics`.
- `@lexsank/nexus-rpg-runtime`: compone `core-dialogue-narrative` + `core-quests-progression` + `core-loot-requirements` + `core-items-economy` + `core-events-achievements` + `core-entities-characters`.
- `@lexsank/nexus-ai-edge-runtime`: compone `core-asr` + `core-slm` + `core-vlm` + `core-hw-router` + `core-mcp`.

### Sistema de Diseño Multiplataforma
- `packages/core-tokens` (OKLCH → CSS `@theme` y Kotlin), `core-bus`, `core-kinematics`, `core-a11y`, `platform-web` (React 19 + Tailwind v4) y `platform-android` (Jetpack Compose + Skia).

---

## Inicio Rápido y Verificación

**Requisitos:** Node.js `>= 24.0.0`, npm `>= 10`.

```bash
# Instalar dependencias y enlazar workspaces
npm install --ignore-scripts

# Compilar los 101 paquetes (tsc -b incremental con strictness global)
npm run build:sdk

# Auditoría de gobernanza (101 paquetes) + escaneo de secretos (Shift-Left)
npm run audit:arch
npm run secret:scan

# Suites funcionales + invariantes formales + fuzzing
npm run verify:all

# Pruebas del Design System + benchmarks + regresión perceptual
npm run test

# Benchmark v0.2.0+ con --expose-gc
npm run bench:v020

# Release check + SBOM CycloneDX (103 componentes)
npm run release:check
npm run sbom
```

## Estándares de Revisión y Rendimiento Verificado
- **Code Review (`.github/PULL_REQUEST_TEMPLATE.md`):** CLs pequeños (≤ 200–400 líneas), etiquetas `[blocking]` / `[suggestion]` / `[nit]`, `secret:scan`, tests observables y revisión línea por línea de código IA.
- **Métricas verificadas (`bench:v020` / `stress-redteam-hardening.mjs`):**
  - `LockFreeRingBuffer + HdrHistogram`: `3.92M ops/s` (`p95=1µs`)
  - `BackpressureController` (1M ops overflow): `10.49M ops/s`
  - `FixedBufferPool` (100k + zeroize): `7.17M ops/s`
  - `Soak 5s`: `36.38M ops` (`7.28M ops/s`) | `Soak 10k` `--expose-gc`: `heapDelta = 27.8 KB`
  - `500` intentos de tamper AES-256-GCM: `0` extracciones | ASVS Enterprise: `5/5 PASS`
