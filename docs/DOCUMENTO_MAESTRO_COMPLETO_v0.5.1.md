<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2027-01-02 | Editado: 2027-01-02 -->

# Documento Maestro Completo — LEXSANK_SDK v0.5.1

Panorama integral y verificado del monorepo **`xenonestudio/LEXSANK_SDK`**: arquitectura por capas, scaffolding, catálogo completo de **108 paquetes SDK** (+ Design System Web/Android + 3 apps), suite de **91 scripts de verificación**, seguridad (SAST/SCA/DAST/Secret Scan/Formal/Fuzzing), benchmarks, procesos CI/CD y flujo operativo.

---

## 1. Resumen Ejecutivo y Métricas Verificadas

| Indicador | Valor actual verificado |
| :--- | :--- |
| **Rama / HEAD** | `main` (`a3ed34e`) · último tag: `v0.5.0` (`f2d04af`) |
| **Total paquetes SDK** | **108** (`6` L0 + `68` L1 + `29` L2 + `5` L3) |
| **Design System** | **6** (`core-tokens`, `core-bus`, `core-kinematics`, `core-a11y`, `platform-web`, `platform-android`) |
| **Aplicaciones (`apps/`)** | **3** (`web-sandbox`, `nexus-demo`, `web-viewer`) |
| **Scripts de verificación (`scripts/tests/`)** | **91** |
| **Workflows CI/CD (`.github/workflows/`)** | **3** (`ci-quality-gates.yml`, `ci-slsa.yml`, `sast-codeql.yml`) |
| **Archivos/líneas SDK (L0–L3)** | **415** archivos · **47,833** líneas |
| **Gobernanza (`audit-governance.mjs`)** | `108 packages checked | violations=0` |
| **Aislamiento (`verify-isolation-matrix.mjs`)** | `staticViolations=0 | standalone=97/97 | combos=6/6` |
| **Vulnerabilidades (`npm audit --audit-level=low`)** | **0** |
| **Secret Scan (`npm run secret:scan`)** | `881 files scanned | findings=0` |
| **DAST HTTP en vivo (`npm run test:dast`)** | **8/8 sondas PASS** |
| **Verificación formal + Fuzzing** | `mlsStates=1600, bftStatePairs=1280, violations=0` · `4×2500 PASS` |
| **SBOM CycloneDX** | `109` componentes (`.antigravity/sbom.cdx.json`) |

---

## 2. Arquitectura por Capas y Reglas Inviolables

```mermaid
flowchart TD
    APPS["Aplicaciones (apps/* — 3)\nweb-sandbox | nexus-demo | web-viewer"]
    L3["Nivel 3 — LexSank Nexus (packages/level-3/* — 5 raíces de composición)\nPermite composición transversal L1↔L1 y registro de adaptadores L2"]
    L2["Nivel 2 — Adaptadores (packages/adapters/* — 29 paquetes)\nE/S física, SQL, HTTP/WS, GPU, IA local/nube, PQC, custodia"]
    L1["Nivel 1 — Dominios Puros (packages/level-1/* — 68 paquetes)\n0 deps externas | 0 node:* | 0 acoplamiento horizontal"]
    L0["Nivel 0 — Núcleo Fundacional (packages/level-0/* — 6 paquetes)\nFreeze Gate: canonical, time, kernel, crypto, patterns, resilience"]
    DS["Design System Multiplataforma (6 paquetes)\ncore-tokens | core-bus | core-kinematics | core-a11y | platform-web | platform-android"]

    APPS --> L3
    APPS --> L2
    APPS --> DS
    L3 --> L2
    L3 --> L1
    L2 --> L1
    L2 --> L0
    L1 --> L0
```

### Reglas inviolables auditadas automáticamente
1. **Aislamiento unidireccional:** L0 → nada; L1 → solo L0 (sin L1↔L1 ni `node:*`); L2 → L0 + puertos L1 (sin L2↔L2); L3 → composición transversal.
2. **TypeScript estricto global (`tsconfig.base.json`):** `target: "ES2022"`, `module: "NodeNext"`, `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`.
3. **Errores explícitos (`Result<T, E>`):** sin excepciones no controladas en lógica de dominio.
4. **Determinismo temporal y numérico:** reloj inyectado (`ClockProvider` / `BoundedHlcClock`), sin `Date.now()`/`new Date()`/`Math.random()` fuera de `core-time`, y aritmética entera/punto fijo (`FIXED_SCALE = 10_000`, `bigint` en economía).
5. **Seguridad *fail-closed*:** `canonicalJson`, `safeJsonReviver`, `isForbiddenKey`, `redactObject`, `timingSafeEqualHex` y `zeroize`.
6. **Firma de autoría obligatoria:** `// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`.

---

## 3. Scaffolding del Monorepo

```text
LEXSANK_SDK/
├── apps/
│   ├── web-sandbox/                 # Vite + React 19 + Playwright + axe-core
│   ├── nexus-demo/                  # Demo E2E CLI (4 raíces L3 + SQLite real)
│   └── web-viewer/                  # Visor interactivo en navegador (flow field, raycast, clima)
├── packages/
│   ├── level-0/                     # 6 paquetes núcleo (Freeze Gate)
│   ├── level-1/                     # 68 paquetes de dominio puro
│   ├── adapters/                    # 29 adaptadores de E/S e integración
│   ├── level-3/                     # 5 raíces de composición LexSank Nexus
│   ├── core-tokens/                 # Tokens OKLCH -> CSS @theme & Kotlin
│   ├── core-bus/                    # ReactiveBus tipado, FSM, SubscriptionScope
│   ├── core-kinematics/             # Resortes analíticos, FLIP, óptica, PerformanceGovernor
│   ├── core-a11y/                   # RovingTabindex, FocusTrapStack, AccessibilityGovernor
│   ├── platform-web/                # React 19 + Tailwind v4 UI Kit espacial
│   └── platform-android/            # Jetpack Compose + Skia + BOM + LegacyXmlBridge
├── scripts/
│   ├── audit-governance.mjs         # Auditoría arquitectónica y de higiene (L0–L3)
│   ├── secret-scan.mjs              # Escaneo Shift-Left de secretos
│   └── tests/                       # 91 suites automatizadas
├── tooling/
│   ├── benchmarks/                  # Zero-Leak GC, 120Hz budget, Colab T4 notebook
│   ├── formal/                      # Verificador exhaustivo MLS/BFT
│   ├── fuzz/                        # 4 fuzzers deterministas x 2,500 iteraciones
│   ├── release-check/               # Compuerta de release y API surface lock
│   ├── supply-chain/                # Generador SBOM CycloneDX
│   └── visual-regression/           # Comparador perceptual CIEDE2000 (Delta-E < 1.0)
├── docs/                            # Especificaciones, reportes, manuales y trazabilidad
└── .github/                         # CODEOWNERS, dependabot, PR template, 3 workflows CI
```

---

## 4. Listado Completo de Componentes (108 Paquetes SDK + Design System + Apps)

### 4.1 Nivel 0 — Núcleo Fundacional (6 paquetes)
| Paquete | Versión | Archivos | Líneas | Dependencias internas |
| :--- | :---: | :---: | :---: | :--- |
| `@lexsank/core-canonical` | `0.2.0` | 1 | 269 | _ninguna_ |
| `@lexsank/core-crypto` | `0.2.0` | 2 | 666 | `core-kernel`, `core-time` |
| `@lexsank/core-kernel` | `0.2.0` | 1 | 133 | `core-canonical`, `core-time` |
| `@lexsank/core-patterns` | `0.2.0` | 1 | 129 | _ninguna_ |
| `@lexsank/core-resilience` | `0.2.0` | 1 | 286 | `core-kernel`, `core-time` |
| `@lexsank/core-time` | `0.2.0` | 1 | 167 | _ninguna_ |

### 4.2 Nivel 1 — Dominios Puros (68 paquetes)
| Paquete | Versión | Archivos | Líneas | Dependencias internas |
| :--- | :---: | :---: | :---: | :--- |
| `@lexsank/core-access` | `0.2.0` | 8 | 522 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-address` | `0.2.0` | 1 | 103 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-agent-ai` | `0.3.2` | 7 | 590 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-ai` | `0.2.0` | 17 | 1776 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-asr` | `0.3.2` | 7 | 871 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-audit` | `0.2.0` | 1 | 354 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-auth` | `0.2.0` | 1 | 570 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-cinematics-camera` | `0.3.2` | 6 | 471 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-config` | `0.2.0` | 7 | 530 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-control-plane` | `0.3.0` | 3 | 400 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-coordination` | `0.2.0` | 6 | 499 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-crafting` | `0.5.0` | 1 | 100 | `core-kernel`, `core-time` |
| `@lexsank/core-currency` | `0.2.0` | 1 | 202 | `core-canonical`, `core-kernel`, `core-resilience` |
| `@lexsank/core-dialogue-narrative` | `0.3.2` | 4 | 303 | `core-canonical`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-entities-characters` | `0.3.2` | 1 | 164 | `core-canonical`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-eval` | `0.2.0` | 5 | 582 | `core-kernel`, `core-time` |
| `@lexsank/core-events-achievements` | `0.3.2` | 4 | 267 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-face-mapping` | `0.2.0` | 1 | 327 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-feature-flags` | `0.3.0` | 1 | 99 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-global-state` | `0.3.2` | 1 | 134 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-gpu` | `0.3.0` | 4 | 399 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-graph` | `0.2.0` | 4 | 328 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-hardware` | `0.2.0` | 6 | 469 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-hw-router` | `0.3.2` | 18 | 1206 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-i18n` | `0.3.0` | 1 | 133 | `core-canonical`, `core-kernel` |
| `@lexsank/core-identity` | `0.3.0` | 5 | 360 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-identity-media` | `0.2.0` | 1 | 42 | `core-canonical`, `core-crypto`, `core-patterns` |
| `@lexsank/core-intelligence` | `0.2.0` | 9 | 1927 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-items-economy` | `0.3.2` | 8 | 532 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-layout` | `0.2.0` | 1 | 91 | `core-canonical`, `core-crypto`, `core-kernel` |
| `@lexsank/core-loot-requirements` | `0.3.2` | 4 | 357 | `core-canonical`, `core-crypto`, `core-kernel` |
| `@lexsank/core-mcp` | `0.3.2` | 6 | 527 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-memory` | `0.2.0` | 5 | 742 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-net` | `0.3.0` | 1 | 180 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-net-sync` | `0.3.2` | 1 | 123 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-notifications` | `0.2.0` | 1 | 148 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-observability` | `0.2.0` | 6 | 978 | `core-canonical`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-opt` | `0.2.0` | 5 | 377 | `core-kernel`, `core-time` |
| `@lexsank/core-p2p` | `0.2.0` | 2 | 703 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-physics-fixed` | `0.5.0` | 1 | 83 | `core-kernel` |
| `@lexsank/core-policy` | `0.2.0` | 6 | 520 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-policy-invariant` | `0.3.0` | 3 | 342 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-profile` | `0.2.0` | 1 | 100 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-quests-progression` | `0.3.2` | 5 | 344 | `core-canonical`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-rbac` | `0.2.0` | 1 | 201 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-relations` | `0.2.0` | 1 | 126 | `core-canonical`, `core-kernel` |
| `@lexsank/core-replay` | `0.5.0` | 1 | 79 | `core-canonical`, `core-crypto`, `core-kernel` |
| `@lexsank/core-resilience-runtime` | `0.2.0` | 8 | 1159 | `core-canonical`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-safety` | `0.3.0` | 4 | 375 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-scheduler` | `0.2.0` | 8 | 769 | `core-canonical`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-schema` | `0.2.0` | 7 | 636 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-security` | `0.2.0` | 29 | 2928 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-signatures` | `0.3.0` | 5 | 403 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-slm` | `0.3.2` | 10 | 965 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-ssh` | `0.3.2` | 6 | 429 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-time` |
| `@lexsank/core-store` | `0.2.0` | 4 | 370 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-stream` | `0.2.0` | 5 | 278 | `core-kernel`, `core-time` |
| `@lexsank/core-sync` | `0.2.0` | 24 | 3487 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-telemetry` | `0.2.0` | 7 | 1173 | `core-canonical`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-telemetry-diagnostics` | `0.3.2` | 2 | 283 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-testing` | `0.3.0` | 4 | 262 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/core-transformation` | `0.2.0` | 8 | 432 | _ninguna_ |
| `@lexsank/core-transport` | `0.2.0` | 11 | 1993 | `core-canonical`, `core-crypto`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-vehicles` | `0.3.2` | 5 | 397 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-time` |
| `@lexsank/core-vlm` | `0.3.2` | 6 | 747 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-weather-atmosphere` | `0.3.2` | 5 | 399 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/core-worker` | `0.2.0` | 6 | 559 | `core-canonical`, `core-kernel`, `core-patterns`, `core-resilience`, `core-time` |
| `@lexsank/core-world-frames` | `0.3.2` | 1 | 179 | `core-canonical`, `core-kernel`, `core-time` |

### 4.3 Nivel 2 — Adaptadores y Puentes (29 paquetes)
| Paquete | Versión | Archivos | Líneas | Dependencias internas |
| :--- | :---: | :---: | :---: | :--- |
| `@lexsank/adapter-ai-gemini` | `0.3.1` | 1 | 209 | `core-ai`, `core-canonical`, `core-kernel`, `core-net`, `core-time` |
| `@lexsank/adapter-ai-ollama` | `0.3.1` | 1 | 148 | `core-ai`, `core-canonical`, `core-kernel`, `core-net`, `core-time` |
| `@lexsank/adapter-ai-openai-compat` | `0.3.1` | 1 | 175 | `core-ai`, `core-canonical`, `core-kernel`, `core-net`, `core-time` |
| `@lexsank/app-shell` | `0.2.0` | 1 | 117 | `core-audit`, `core-kernel`, `core-telemetry` |
| `@lexsank/adapter-custody-adaptive` | `0.2.0` | 2 | 808 | `adapter-pqc-node`, `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/adapter-gnmi` | `0.3.2` | 1 | 90 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/adapter-gpu-cuda` | `0.3.2` | 1 | 150 | `core-gpu`, `core-kernel` |
| `@lexsank/adapter-gpu-metal` | `0.3.2` | 1 | 162 | `core-gpu`, `core-kernel` |
| `@lexsank/adapter-gpu-vulkan` | `0.3.2` | 1 | 163 | `core-gpu`, `core-kernel` |
| `@lexsank/adapter-gpu-webgpu` | `0.3.1` | 1 | 119 | `core-gpu`, `core-kernel`, `core-time` |
| `@lexsank/adapter-http-client` | `0.3.1` | 1 | 191 | `core-canonical`, `core-kernel`, `core-net`, `core-time` |
| `@lexsank/adapter-http-health` | `0.3.1` | 1 | 106 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/adapter-items-sql` | `0.4.1` | 1 | 139 | `core-canonical`, `core-items-economy`, `core-kernel`, `core-time` |
| `@lexsank/adapter-local-slm` | `0.3.2` | 3 | 255 | `core-canonical`, `core-crypto`, `core-kernel`, `core-slm`, `core-time` |
| `@lexsank/adapter-local-vlm` | `0.3.2` | 3 | 211 | `core-canonical`, `core-crypto`, `core-kernel`, `core-time`, `core-vlm` |
| `@lexsank/adapter-mikrotik` | `0.3.2` | 1 | 144 | `core-canonical`, `core-control-plane`, `core-kernel`, `core-time` |
| `@lexsank/adapter-netflow` | `0.3.2` | 1 | 122 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/adapter-persistence` | `0.2.0` | 12 | 1918 | `core-canonical`, `core-crypto`, `core-kernel`, `core-resilience`, `core-telemetry`, `core-time` |
| `@lexsank/adapter-pqc-node` | `0.2.0` | 1 | 407 | `core-auth`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/adapter-quests-store` | `0.4.1` | 1 | 98 | `core-canonical`, `core-kernel`, `core-quests-progression` |
| `@lexsank/adapter-secrets-env` | `0.3.1` | 1 | 85 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/adapter-sockets-node` | `0.2.0` | 1 | 173 | `core-kernel`, `core-time`, `core-transport` |
| `@lexsank/adapter-sockets-web` | `0.2.0` | 1 | 160 | `core-kernel`, `core-time`, `core-transport` |
| `@lexsank/adapter-storage-indexeddb` | `0.3.1` | 1 | 186 | `core-canonical`, `core-kernel`, `core-time` |
| `@lexsank/adapter-telemetry-otlp-http` | `0.3.1` | 1 | 120 | `core-canonical`, `core-kernel`, `core-net`, `core-telemetry`, `core-time` |
| `@lexsank/adapter-tinyasr` | `0.3.2` | 4 | 304 | `core-asr`, `core-canonical`, `core-crypto`, `core-kernel`, `core-time` |
| `@lexsank/adapter-ubiquiti` | `0.3.2` | 1 | 144 | `core-canonical`, `core-control-plane`, `core-kernel`, `core-time` |
| `@lexsank/adapter-weather-store` | `0.4.1` | 1 | 54 | `core-canonical`, `core-kernel`, `core-weather-atmosphere` |
| `@lexsank/adapter-webhook-hmac` | `0.3.1` | 1 | 76 | `core-crypto`, `core-kernel`, `core-time` |

### 4.4 Nivel 3 — LexSank Nexus (5 raíces de composición)
| Paquete | Versión | Archivos | Líneas | Dependencias internas |
| :--- | :---: | :---: | :---: | :--- |
| `@lexsank/nexus-ai-edge-runtime` | `0.4.0` | 1 | 100 | `core-asr`, `core-canonical`, `core-crypto`, `core-hw-router`, `core-kernel`, `core-mcp`, `core-slm`, `core-time`, `core-vlm` |
| `@lexsank/nexus-gpu-orchestrator` | `0.3.3` | 1 | 154 | `core-canonical`, `core-gpu`, `core-hw-router`, `core-kernel`, `core-time` |
| `@lexsank/nexus-rpg-runtime` | `0.3.3` | 1 | 135 | `core-canonical`, `core-crypto`, `core-dialogue-narrative`, `core-entities-characters`, `core-events-achievements`, `core-items-economy`, `core-kernel`, `core-loot-requirements`, `core-quests-progression`, `core-time` |
| `@lexsank/nexus-server-runtime` | `0.5.1` | 1 | 148 | `core-canonical`, `core-crypto`, `core-kernel`, `core-replay`, `core-time` |
| `@lexsank/nexus-world-runtime` | `0.3.3` | 1 | 108 | `core-canonical`, `core-cinematics-camera`, `core-crypto`, `core-kernel`, `core-net-sync`, `core-telemetry-diagnostics`, `core-time`, `core-vehicles`, `core-weather-atmosphere`, `core-world-frames` |

### 4.5 Design System Multiplataforma (5 paquetes TS + `platform-android`)
| Paquete | Versión | Archivos | Líneas | Dependencias internas |
| :--- | :---: | :---: | :---: | :--- |
| `@lexsank/core-tokens` | `0.1.0` | 8 | 1004 | _ninguna_ |
| `@lexsank/core-bus` | `0.1.0` | 10 | 923 | _ninguna_ |
| `@lexsank/core-kinematics` | `0.1.0` | 13 | 982 | _ninguna_ |
| `@lexsank/core-a11y` | `0.1.0` | 9 | 675 | `core-bus` |
| `@lexsank/platform-web` | `0.1.0` | 40 | 3344 | `core-a11y`, `core-bus`, `core-kinematics`, `core-tokens` |
- `packages/platform-android`: módulo Kotlin Jetpack Compose + Skia + BOM (`sdk-bom`) + `LegacyXmlBridge.kt`.

### 4.6 Aplicaciones (`apps/` — 3)
- **`@lexsank/nexus-demo`** (`apps/nexus-demo`, `v0.4.1`, 1 archivos)
- **`@lexsank/web-sandbox`** (`apps/web-sandbox`, `v0.1.0`, 2 archivos)
- **`web-viewer`** (`apps/web-viewer`, `v0.5.1`, 2 archivos)

---

## 5. Procesos, Seguridad y Compuertas de Calidad (Shift-Left & DORA)

| Capa | Herramienta / Proceso | Estado / Resultado |
| :--- | :--- | :--- |
| **Compilación incremental** | `npm run build:sdk` (`tsc -b tsconfig.build.json`) | **0 errores**, `strict` global en `tsconfig.base.json` |
| **SAST** | `.github/workflows/sast-codeql.yml` + `audit-governance.mjs` | `108 packages checked | violations=0` |
| **SCA** | `.github/dependabot.yml` + `npm audit --audit-level=low` | **0 vulnerabilidades** |
| **Secret Scanning** | `npm run secret:scan` (`scripts/secret-scan.mjs`) | `881 files scanned | findings=0` |
| **DAST HTTP en vivo** | `npm run test:dast` (`scripts/tests/verify-dast-live.mjs`) | **8/8 sondas PASS** (headers, 403, 404, 405, HMAC, replay 409, tamper 401, expirado 401, >4KB 413) |
| **Verificación Formal** | `npm run formal:check` | `mlsStates=1600, bftStatePairs=1280, violations=0` |
| **Fuzzing Determinista** | `npm run fuzz` | `4 targets x 2500 iterations PASS` |
| **Supply Chain / SBOM** | `npm run sbom` + `.github/workflows/ci-slsa.yml` | CycloneDX **109 componentes** |
| **API Surface & Release** | `npm run release:check` | **PASS** (0 leaks, Web registry + Android BOM) |
| **Code Review** | `.github/PULL_REQUEST_TEMPLATE.md` | CLs ≤ 200–400L, `[blocking]`/`[suggestion]`/`[nit]`, revisión IA |

---

## 6. Métricas de Rendimiento Verificadas

| Benchmark | Resultado |
| :--- | :--- |
| `BackpressureController` (1M ops overflow) | **10,487,325 ops/s** (`95.35 ms`) |
| `FixedBufferPool` (100k acquire/release + `zeroize`) | **7,174,785 ops/s** (`13.94 ms`) |
| `Soak 5s` sobrecarga sostenida | **36,385,000 ops** (**7.28M ops/s**, `heapDelta = 8.43 MB`) |
| `LockFreeRingBuffer + HdrHistogram` (50k) | **3,916,592 ops/s** (`p50=1µs`, `p95=1µs`) |
| `Mux18B + StreamAccumulator + Reassembler` (5k) | **84,479 ops/s** (`p95=22µs`) |
| `canonicalJson + redactObject` (5k) | **40,371 ops/s** (`p95=44µs`) |
| `WebCryptoFrameSigner` cacheado (1k sign+verify) | **7,961 ops/s** (`p95=187µs`) |
| `ImmutableAuditLedger` dual-sig (500) | **2,675 ops/s** (`p95=584µs`) |
| `Soak 10k` (`--expose-gc`) | **`heapDelta = 27.8 KB`** |
| Tamper `AES-256-GCM` (500 intentos) | **0 extracciones** |

---

## 7. Catálogo Completo de Scripts y Pruebas

### 7.1 Scripts raíz (`scripts/`)
- `scripts/audit-governance.mjs`
- `scripts/gen-structure.mjs`
- `scripts/secret-scan.mjs`

### 7.2 Suites de prueba y verificación (`scripts/tests/` — 91)
- `scripts/tests/bench-sockets-loopback-gc.mjs`
- `scripts/tests/benchmark-v020.mjs`
- `scripts/tests/break-it-v020.mjs`
- `scripts/tests/heavy-load-v020.mjs`
- `scripts/tests/integration-db-scale-v020.mjs`
- `scripts/tests/load-dynamic-military-grade.mjs`
- `scripts/tests/overload-saturation-v020.mjs`
- `scripts/tests/run-unified-suite.mjs`
- `scripts/tests/sim-1m-connections-v020.mjs`
- `scripts/tests/soak-10m-multicore-v020.mjs`
- `scripts/tests/stress-break-limits.mjs`
- `scripts/tests/stress-chaos-security-v020.mjs`
- `scripts/tests/stress-redteam-hardening.mjs`
- `scripts/tests/verify-access.mjs`
- `scripts/tests/verify-adapter-ai-gemini.mjs`
- `scripts/tests/verify-adapter-ai-ollama.mjs`
- `scripts/tests/verify-adapter-ai-openai-compat.mjs`
- `scripts/tests/verify-adapter-gpu-webgpu.mjs`
- `scripts/tests/verify-adapter-http-client.mjs`
- `scripts/tests/verify-adapter-http-health.mjs`
- `scripts/tests/verify-adapter-local-slm.mjs`
- `scripts/tests/verify-adapter-local-vlm.mjs`
- `scripts/tests/verify-adapter-secrets-env.mjs`
- `scripts/tests/verify-adapter-storage-indexeddb.mjs`
- `scripts/tests/verify-adapter-telemetry-otlp-http.mjs`
- `scripts/tests/verify-adapter-tinyasr.mjs`
- `scripts/tests/verify-adapter-webhook-hmac.mjs`
- `scripts/tests/verify-ai-runtime.mjs`
- `scripts/tests/verify-asr.mjs`
- `scripts/tests/verify-asvs-enterprise.mjs`
- `scripts/tests/verify-block4.mjs`
- `scripts/tests/verify-compliance-controls.mjs`
- `scripts/tests/verify-config.mjs`
- `scripts/tests/verify-control-plane.mjs`
- `scripts/tests/verify-coordination.mjs`
- `scripts/tests/verify-crypto-extensions.mjs`
- `scripts/tests/verify-crypto-kat.mjs`
- `scripts/tests/verify-custody-adaptive.mjs`
- `scripts/tests/verify-dast-live.mjs`
- `scripts/tests/verify-eval.mjs`
- `scripts/tests/verify-feature-flags.mjs`
- `scripts/tests/verify-game-persistence.mjs`
- `scripts/tests/verify-gpu-rt-adapters.mjs`
- `scripts/tests/verify-gpu.mjs`
- `scripts/tests/verify-graph.mjs`
- `scripts/tests/verify-hardware.mjs`
- `scripts/tests/verify-high-assurance.mjs`
- `scripts/tests/verify-hw-router.mjs`
- `scripts/tests/verify-i18n.mjs`
- `scripts/tests/verify-identity.mjs`
- `scripts/tests/verify-industrial-qa.mjs`
- `scripts/tests/verify-isolation-matrix.mjs`
- `scripts/tests/verify-mcp.mjs`
- `scripts/tests/verify-mls-hw-auth.mjs`
- `scripts/tests/verify-net.mjs`
- `scripts/tests/verify-nexus-ai-edge.mjs`
- `scripts/tests/verify-nexus-l3.mjs`
- `scripts/tests/verify-nexus-rpg.mjs`
- `scripts/tests/verify-nexus-server.mjs`
- `scripts/tests/verify-nexus-v020.mjs`
- `scripts/tests/verify-nexus-world.mjs`
- `scripts/tests/verify-observability.mjs`
- `scripts/tests/verify-opt.mjs`
- `scripts/tests/verify-p2p-transport.mjs`
- `scripts/tests/verify-persistence-live.mjs`
- `scripts/tests/verify-persistence.mjs`
- `scripts/tests/verify-phase-5a.mjs`
- `scripts/tests/verify-phase-5b.mjs`
- `scripts/tests/verify-phase-5c.mjs`
- `scripts/tests/verify-policy-invariant.mjs`
- `scripts/tests/verify-policy.mjs`
- `scripts/tests/verify-pqc.mjs`
- `scripts/tests/verify-resilience-runtime.mjs`
- `scripts/tests/verify-safety.mjs`
- `scripts/tests/verify-scheduler.mjs`
- `scripts/tests/verify-schema.mjs`
- `scripts/tests/verify-signatures.mjs`
- `scripts/tests/verify-slm.mjs`
- `scripts/tests/verify-ssh.mjs`
- `scripts/tests/verify-store.mjs`
- `scripts/tests/verify-stream.mjs`
- `scripts/tests/verify-sync-contracts.mjs`
- `scripts/tests/verify-tactical-resilience.mjs`
- `scripts/tests/verify-telemetry-audit.mjs`
- `scripts/tests/verify-testing.mjs`
- `scripts/tests/verify-transformation.mjs`
- `scripts/tests/verify-transport-extensions.mjs`
- `scripts/tests/verify-v020.mjs`
- `scripts/tests/verify-vlm.mjs`
- `scripts/tests/verify-wave-a-net.mjs`
- `scripts/tests/verify-worker.mjs`

---

## 8. Comandos Operativos Clave

```bash
# Compilar los 108 paquetes SDK + apps
npm run build:sdk

# Ejecutar la suite completa (gobernanza + L0–L3 + DAST + formal + fuzzing)
npm run verify:all

# Pruebas del Design System + benchmarks + regresión visual (49/49)
npm run test

# Seguridad Shift-Left y DAST en vivo
npm run audit:arch
npm run secret:scan
npm run test:dast
npm run release:check
npm run sbom

# Benchmarks y demostraciones
npm run bench:v020
npm run demo:nexus     # Flujo E2E con 4 raíces L3 + SQLite real
npm run viewer         # Visor interactivo en http://127.0.0.1:4173
```

---

## 9. Historial de Releases y Hitos Principales

- **`v0.1.x` – `v0.2.0`:** Design System (OKLCH, 120 FPS, WCAG 2.2 AA), Nivel 0 (6 pkgs), dominios base L1, PQC híbrido, custodia adaptativa, MLS, HW Auth, DDIL/BFT.
- **`v0.3.0` – `v0.3.1`:** `core-safety`, `core-testing`, `core-i18n`, `core-feature-flags`, `core-net`, `core-gpu`, 10 adaptadores L2 (WebGPU, OTLP, IndexedDB, AI Gemini/Ollama/OpenAI, HTTP health/client, HMAC, secrets-env).
- **`v0.3.2`:** Fases 1–5c (IA local ASR/SLM/VLM + HW router, MCP/SSH, redes MikroTik/Ubiquiti/NetFlow/gNMI, 12 paquetes de simulación/RPG/economía/narrativa/diagnóstico), extensión RT/HDR de `core-gpu`, fix CVE `ws`.
- **`v0.3.3`:** Adaptadores GPU RT L2 (`gpu-vulkan`, `gpu-metal`, `gpu-cuda`).
- **`v0.4.0`:** 4 primeras raíces L3 (`nexus-gpu-orchestrator`, `nexus-world-runtime`, `nexus-rpg-runtime`, `nexus-ai-edge-runtime`), strictness global en `tsconfig.base.json`, gobernanza L3, auditoría forense, P1/P2 DRY, `secret-scan.mjs`, optimizaciones `O(1)` de colas.
- **`v0.5.0`:** Profundización 11/11 paquetes (Bloque 1), 3 adaptadores SQLite L2 (`items-sql`, `quests-store`, `weather-store`), `apps/nexus-demo`, y 3 nuevos módulos L1 (`core-physics-fixed`, `core-crafting`, `core-replay`).
- **`v0.5.1` (actual en `main`):** `nexus-server-runtime` (5.ª raíz L3), `verify-dast-live.mjs` (8/8 sondas HTTP en vivo) y `apps/web-viewer` interactivo.
