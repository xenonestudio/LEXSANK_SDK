<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-29 -->

# BITÁCORA — LEXSANK_SDK

## 2026-12-15 — Inicialización del Monorepo y Fase 1 (`core-tokens`)
- **Decisión:** Adoptar monorepo npm workspaces con separación estricta por niveles (`Nivel 0`: `core-tokens`; `Nivel 1`: `core-bus`, `core-kinematics`, `core-a11y`; `Nivel 2`: `platform-web`, `platform-android`; `tooling`).
- **Archivo base:** Especificación maestra archivada en `docs/specs/01-arquitectura.md`.
- **Fase 1 (`core-tokens`):** Implementación del esquema W3C Design Tokens 2025.10, primitivas perceptuales OKLCH, derivación algorítmica de estados (`idle`, `hover`, `pressed`, `focus-ring`, `disabled`), superficies espaciales ($Z_0 \dots Z_5$), constantes de resorte y compilador AST determinista a CSS (`@theme`) y Kotlin (`SdkDesignTokens.kt`), con validación Delta-E ($\Delta E_{00} < 1.0$).

## 2026-12-15 — Fase 2 (`core-bus`)
- **Archivo base:** Especificación archivada en `docs/specs/02-fase-2-core-bus.md`.
- **Implementación:** `@lexsank/core-bus` con `ReactiveBus` (cola FIFO contra reentrancia, selectores $O(1)$, `Object.freeze` en `devMode`), `createFsmReducer`, `SubscriptionScope` (LIFO + `AbortSignal`) y `MemoryAuditor` (`WeakRef` / `FinalizationRegistry`).
- **Verificación:** 6/6 pruebas aprobadas (aislamiento de 1,000 eventos, reentrancia FIFO, FSM Overlay, estrés de 10,000 ciclos / 250,000 suscripciones con 0 fugas).

## 2026-12-15 — Fase 3 (`core-kinematics`)
- **Archivo base:** Especificación archivada en `docs/specs/03-fase-3-core-kinematics.md`.
- **Implementación:** `@lexsank/core-kinematics` con solucionador analítico exacto de resortes (`stepSpringParticle`, `SPRING_PRESETS`, `retargetParticle`), planificador auto-suspendible (`KinematicScheduler`), motor geométrico FLIP con contra-escala inversa (`FlipTransition`) y óptica espacial gaussiana (`computeOpticalSurface`).
- **Verificación:** 8/8 pruebas aprobadas (invarianza 60Hz vs 120Hz con $\Delta x < 10^{-12}$, continuidad $C^1$ ante interrupción en vuelo, precisión FLIP `scale * inverseScale === 1`, auto-suspensión en reposo).

## 2026-12-15 — Fases 4 (`core-a11y`) y 5 (`platform-web`)
- **Archivos base:** Especificaciones archivadas en `docs/specs/04-fase-4-core-a11y.md` y `docs/specs/05-fase-5-platform-web.md`.
- **Fase 4 (`@lexsank/core-a11y`):** `RovingTabindexEngine` (direccional, RTL, typeahead 650ms, salto de ítems deshabilitados), `FocusTrapStack` LIFO, `buildTabTriggerSemantics`/`buildOverlayTriggerSemantics` y `AccessibilityGovernor` (degradación a `instant`). 6/6 pruebas OK.
- **Fase 5 (`@lexsank/platform-web`):** `styles/base.css` + `focus-ring.css`, runtime (`useBusSelector`, `useSubscriptionScope`, `useSpringDriver`, `AccessibilityProvider`), primitivas (`SpatialSurface`, `FocusTrapPortal`) y componentes (`SpatialButton`, `SpatialTabs`, `SpatialDialog`). 4/4 pruebas OK (0 re-renders en 500 `pointermove`, bundle compilado `5.92 KB` gzipped < `14.0 KB`).

## 2026-12-15 — Fase 7 (`tooling/benchmarks` y `tooling/visual-regression`)
- **Archivo base:** Especificación archivada en `docs/specs/07-fase-7-tooling-benchmarks.md`.
- **Implementación:** `@lexsank/tooling-benchmarks` (puerta Zero-Leak V8 `--expose-gc` con `WeakRef` sobre 10,000 ciclos, invarianza cinemática + presupuesto P95 `< 2.5ms` con 1,000 partículas a 120Hz, analizador de trazas CDP y `SpatialKinematicsBenchmark.kt`) y `@lexsank/tooling-visual-regression` (`computeDeltaE2000`, baselines Z0–Z5 y comparador cruzado Web vs Android).
- **Verificación:** 6/6 pruebas de Fase 7 aprobadas (0 instancias sobrevivientes tras GC, `maxDeltaE00 = 0 < 1.0`, `typecheck` 0 errores en los 7 paquetes).

## 2026-12-15 — Fase 6 (`platform-android`)
- **Archivo base:** Especificación archivada en `docs/specs/06-fase-6-platform-android.md`.
- **Implementación:** Módulo Android Jetpack Compose (`compileSdk 36`, `minSdk 26`, Compose Unstyled, Compose Compiler Metrics) con `GeneratedTokens.kt` sincronizado desde `core-tokens`, runtime (`AndroidReactiveBus`, `AndroidSubscriptionScope`, `AndroidA11yEnvironment`), capas Skia (`SpatialSurface`, `sdkInsetFocusRing`), `FocusTrapBox`, `SpatialButton`, `SpatialTabs` (`LookaheadScope`, 48dp touch targets) y `SpatialModal` (`BackHandler` + `paneTitle`), más tests unitarios JUnit.

## 2026-12-15 — Fase 8 (Empaquetado, Gobernanza SemVer y Adopción — Release Readiness)
- **Archivo base:** Especificación archivada en `docs/specs/08-fase-8-empaquetado-gobernanza.md`.
- **Web:** `sideEffects: false` en `core-*`, alias `./styles.css`, capas `@layer sdk.tokens, sdk.base, sdk.components`, `<SdkPortalRoot>` y `packages/platform-web/registry.json` compatible con `shadcn` CLI.
- **Android:** `packages/platform-android/bom/build.gradle.kts` (`sdk-bom`) y puente `LegacyXmlBridge.kt` (`rememberLegacyXmlColor`) para adopción Strangler Fig.
- **Gobernanza y CI:** `tooling/release-check/verify-release.mjs`, `docs/api-surface.lock.json` y `.github/workflows/ci-quality-gates.yml`. Pipeline completo `build + typecheck + test (35/35) + release:check` en verde.

## 2026-12-15 — UI Kit Parte 1 (Materiales Físicos, Iluminación Espacial y Superficies)
- **Archivo base:** Especificación archivada en `docs/specs/ui-kit-01-materiales-superficies.md`.
- **Calibración OKLCH:** Superficies $Z_0 \dots Z_5$ recalibradas a *Obsidian Slate* (oscuro, $H = 260^\circ$) y *Alabaster Daylight* (claro, $H = 255^\circ$) en `surfaces.tokens.json`, baselines CIEDE2000 y `GeneratedTokens.kt`.
- **Web y Android:** Nuevo `packages/platform-web/styles/materials.css` (grano estocástico SVG 128px, oclusión en 2 etapas, cristal esmerilado `blur+saturate`), `<SpatialSurface>` con props `grain` y `lightRadius` (`140px`/`240px`), y `MaterialShaders.kt` (`Modifier.sdkSpecularBevel`) en Android.
- **Verificación:** `build`, `typecheck`, **35/35 pruebas** y `release:check` en verde ($\Delta E_{00} = 0 < 1.0$).

## 2026-12-15 — UI Kit Parte 2 (Geometría Concéntrica, Retículas Bento, Tipografía y Densidad)
- **Archivo base:** Especificación archivada en `docs/specs/ui-kit-02-geometria-bento-tipografia.md`.
- **Tokens:** Escala de radios concéntricos (`xs=4, sm=8, md=12, lg=16, xl=24, full=9999`), 8 escalas tipográficas y 4 niveles de contraste textual OKLCH (dark/light) compilados a CSS y Kotlin (`GeneratedTokens.kt`).
- **Web:** `styles/layout-typography.css` (`Plus Jakarta Sans` + `JetBrains Mono`, `.sdk-bento-grid`, `[data-density="compact|comfortable|spacious"]`, `.sdk-tabular-metric`), `<SdkDensityProvider>` (`resolveConcentricOuterRadius`), `<BentoGrid>` y `<BentoCell>`.
- **Android:** `BentoGrid.kt` (`BentoSpan`, `BentoRow`, `BentoCell`) y `DensityAndTypography.kt` (`DensityMode`, `SdkDensityMetrics`, `LocalSdkDensity`, `SdkTypography` con `fontFeatureSettings = "tnum"`).
- **Verificación:** `build`, `typecheck`, **35/35 pruebas**, `release:lock` y `release:check` en verde.

## 2026-12-15 — UI Kit Partes 3 y 4 (Controles Interactivos, Navegación Espacial y Contenedores Flotantes)
- **Archivos base:** Especificaciones archivadas en `docs/specs/ui-kit-03-primitivas-controles.md` y `docs/specs/ui-kit-04-navegacion-flotantes.md`.
- **Parte 3 (Controles):** Actualizado `SpatialButton` (`primary|secondary|ghost|danger`, `loading`, `0.965` snappy squash, hit-slop táctil) y creados `SpatialInput` (`surface.sunken`, slots, `aria-invalid`/`aria-describedby`), `SpatialSwitch`, `SpatialCheckbox` (trazo SVG animado + `mixed`), `SpatialSlider` y `SpatialBadge` en Web + `SpatialButton.kt` / `SpatialControls.kt` en Android.
- **Parte 4 (Navegación y Flotantes):** Creados `FloatingDock` (magnificación gaussiana por resorte + exclusión mutua `hidden` + `safe-area-inset-bottom`), `FloatingNavbar` (cinemática vinculada a velocidad de scroll), `SpatialCommandPalette` ($Z_5$, `top: 18vh`, `RovingTabindexEngine`) en Web + `SpatialBottomSheet.kt` (gestos, rubber-banding logarítmico, `WindowInsets.navigationBars`) y `FloatingDock.kt` en Android.
- **Verificación:** `build`, `typecheck`, **38/38 pruebas** (bundle completo `@lexsank/platform-web`: **11.19 KB gzipped** < `14.0 KB`, 0 re-renders), `release:lock` y `release:check` en verde.

## 2026-12-15 — UI Kit Parte 5 (Visualización de Datos, Estados de Carga y Feedback Espacial)
- **Archivo base:** Especificación archivada en `docs/specs/ui-kit-05-datos-feedback.md`.
- **Web:** Keyframes `@keyframes sdk-shimmer` (con soporte `prefers-reduced-motion`) en `styles/materials.css`, `SpatialToastStack` (apilamiento 3D $Z_5$, expansión en abanico, auto-descarte 4.5s pausable), `SpatialSkeleton` (`aria-busy`, `CLS = 0`), `SpatialEmptyState` y `SpatialDataTable` (ordenamiento `aria-sort`, cifras tabulares alineadas a la derecha, multi-selección + barra flotante $Z_5$).
- **Android:** `SpatialFeedback.kt` (`SpatialSkeleton` en fase `Draw` con respeto a `prefersReducedMotion` y `SpatialEmptyState`).
- **Verificación:** `build`, `typecheck`, **39/39 pruebas** (núcleo **6.09 KB** / UI Kit completo **13.49 KB** gzipped `< 14.0 KB`, 0 re-renders), `release:lock` y `release:check` en verde.

## 2026-12-15 — Instalación de `GEMINI.md` y Sincronización Final de Resortes
- **Reglas del proyecto:** Instalado `GEMINI.md` en la raíz del monorepo con las 6 restricciones arquitectónicas inviolables para Antigravity.
- **Sincronización física:** Constantes de resorte en `core-tokens/primitives/physics.tokens.json` alineadas exactamente con `core-kinematics` y `GEMINI.md` (`snappy: 500/35`, `fluid: 320/32`, `spatial: 260/32.25`, `elastic: 420/22`) y resincronizadas a `tokens.generated.css` y `GeneratedTokens.kt`.

## 2026-12-15 — Manual de Ingeniería y `computeMagneticPull`
- **Manual:** Instalado en `docs/ENGINEERING_MANUAL.md`.
- **Nueva función pura:** `packages/core-kinematics/src/spatial-magnet.ts` (`computeMagneticPull` con singleton congelado zero-allocation fuera de rango) + `spatial-magnet.spec.ts`.
- **Verificación:** `@lexsank/core-kinematics` **10/10 pruebas OK** (41/41 en el monorepo) y `release:check` PASS.

## 2026-12-15 — Endurecimiento de Producción (RTL, IME, Touch Cleanup y `SdkDevToolsProvider`)
- **Guía operativa:** Instalada en `docs/PRODUCTION_CONSIDERATIONS.md`.
- **Cinemática y óptica:** Añadido `KinematicScheduler.setTimeScale(scale)` (cámara lenta para DevTools) y soporte `isRtl` en `computeOpticalSurface`.
- **Web:** Limpieza automática de `--pointer-x`/`--pointer-y` en `pointerup`/`pointercancel` táctiles en `SpatialSurface`, protección `IME` (`compositionstart`/`compositionend`) en `SpatialCommandPalette` y nuevo `<SdkDevToolsProvider enabled>` con inicialización perezosa SSR-safe.
- **Verificación:** **42/42 pruebas OK** en el monorepo y `release:check` PASS.

## 2026-12-15 — Manual de APIs y Seguridad End-to-End + Remediación CVE
- **Manual:** Instalado en `docs/API_AND_SECURITY_MANUAL.md`.
- **Seguridad y API:** Añadidos `redactSensitivePayload` (`core-bus`), `SdkInvariantError` / `sanitizeSpringParameters` (`core-kinematics`), `useControllableState`, `applySafeOklchToken` / `isValidOklchCssValue` y `requireTrustedEvent` en `SpatialButton` (`platform-web`).
- **Auditoría y Supply Chain:** Escaneo anti-XSS/inyección y verificación de 0 dependencias externas en `core-*` añadidos a `tooling/release-check/verify-release.mjs` + `npm audit --audit-level=high` en CI. Remediada vulnerabilidad crítica actualizando `happy-dom` a `^21.0.4` (`0 vulnerabilities`).
- **Verificación:** **46/46 pruebas OK**, `release:check` PASS, `npm audit`: **0 vulnerabilidades**.

## 2026-12-15 — Workflows del Workspace (`.agents/skills/`) y Perfiles GPU `balanced`/`low`
- **Skills de workspace creadas:** `sdk-new-component`, `sdk-perf-audit` y `sdk-release-audit` bajo `.agents/skills/` adaptadas a los scripts y rutas de `LEXSANK_SDK`.
- **Contención GPU Web:** Añadidas reglas `[data-sdk-performance="balanced"]` y `[data-sdk-performance="low"]` en `packages/platform-web/styles/materials.css` (desactivando `backdrop-filter`, grano SVG y sombras multicapa en perfil `low`).

## 2026-12-15 — Manual de Rendimiento Extremo (120 FPS), Retrocompatibilidad y `PerformanceGovernor`
- **Manual:** Instalado en `docs/PERFORMANCE_AND_STANDARDS_MANUAL.md`.
- **Núcleo (`@lexsank/core-kinematics`):** Implementado `PerformanceGovernor` (ring buffer `Float64Array` zero-GC + `p95` + histéresis con *cooldown* para perfiles `high | balanced | low`) + pruebas unitarias.
- **Web y Android:** Pausa automática de `useSpringDriver` cuando `document.visibilityState === 'hidden'`, fallback progresivo `@supports not (backdrop-filter: blur(1px))` en `materials.css`, `minSdk = 24` y detección `PowerManager.isPowerSaveMode` en `A11yEnvironment.kt`.
- **Verificación:** `typecheck` 0 errores en los 7 paquetes, **47/47 pruebas OK** y `release:check` PASS.

## 2026-12-15 — Refactor A & B (Paridad de Tokens, Scheduler Único, Fix `useSpringDriver` y Split de `SpatialTabs`)
- **A (Single Source of Truth):** Añadido `tooling/visual-regression/src/token-parity.spec.ts` (verifica paridad exacta `SPRING_PRESETS` vs `physics.tokens.json`), añadidos tokens `badge.*` a `colors.tokens.json` y migrados todos los `oklch(...)` cromáticos de `platform-web` a variables CSS de `core-tokens` + guard estático en `verify-release.mjs`.
- **B (Scheduler y SRP):** Corregido bug de re-registro en `useSpringDriver` (al volver de reposo `isAtRest -> true`, ahora vuelve a registrarse en `getWebScheduler()` y soporta callback discreto `onRest`), unificado `FloatingDock` y `SpatialTabsList` sobre `getWebScheduler()`, movido `setShouldRender(false)` de `SpatialDialog` a `onRest`, y dividido `spatial-tabs.tsx` (321 líneas) en 4 módulos SRP `< 130` líneas (`tabs-state.ts`, `tabs-list.tsx`, `tabs-trigger.tsx`, `spatial-tabs.tsx`).
- **Verificación:** `build`, `typecheck`, **49/49 pruebas OK**, `release:check` PASS y `npm audit` 0 vulnerabilidades.

## 2026-12-15 — Bloques C y D (Tailwind v4 Build Real, Sandbox Web + Playwright/axe-core + Job Android CI)
- **Bloque C (Web Real):** Instalados `tailwindcss` v4.3.5 + `@tailwindcss/cli` en `platform-web` generando `dist/styles.css` (`8.24 KB` gzipped) con utilidades `.sdk-text-*` para temas dark/light; creado `apps/web-sandbox` (Vite + React 19) + suite E2E `e2e/sdk-browser-gates.spec.ts` (Playwright Chromium + `@axe-core/playwright` + CDP Tracing).
- **Bugs reales detectados y corregidos por Chromium + axe-core:**
  1. `accent.primary` (`L=0.62`) daba contraste `3.71:1` sobre blanco $\rightarrow$ recalibrado a `L=0.54` (`>= 4.5:1` WCAG 2.2 AA) y `semantic.danger` a `L=0.53`, resincronizado a `GeneratedTokens.kt`.
  2. Pequeño shift inicial (`CLS = 0.00007`) en `<SpatialTabsList>` $\rightarrow$ migrado a `useIsomorphicLayoutEffect` logrando **CLS = 0.000**.
- **Bloque D (Android CI):** Añadidos jobs `web-browser-e2e` y `android-quality-gates` (JDK 17, Android SDK, Gradle 8.13, `testDebugUnitTest` + upload de `compose_metrics`) en `.github/workflows/ci-quality-gates.yml`.
- **Verificación:** Playwright Chromium **2/2 PASS** (`axe-core` 0 violaciones críticas/serias, `CLS = 0`, 0 re-renders, CDP P95 `<= 2.5ms`), **49/49** tests unitarios/estrés OK, `release:check` PASS y `npm audit` **0 vulnerabilidades**.

## 2026-12-16 — Endurecimiento Avanzado v0.2.0 (PQC, Custodia Rust/TEE, MLS, Hardware Auth, DDIL/BFT y SLSA)
- **Criptografía Post-Cuántica Híbrida (`@lexsank/adapter-pqc-node`):** `X25519+ML-KEM-768` (`HKDF-SHA256` → clave de sesión 32B para ruta rápida `AES-256-GCM`), `Ed25519+ML-DSA-65`, `SoftwareHsmCustodyAdapter`, verificador SPKI cacheado (`createNodeHardwareSignatureVerifier`) y triple firma anti-downgrade en `ImmutableAuditLedger`.
- **Custodia Adaptativa por Hosting (`@lexsank/adapter-custody-adaptive`):** Resolución en cascada (`tee-enclave` con validación HTTPS/loopback + `nonce` fresco → crate Rust `napi-rs` con `zeroize`/`mlock`/`VirtualLock` y `all_keys_locked()` → fallback `software-node` en cPanel/Serverless).
- **MAC/MLS O(1) y Auth Hardware Opcional:** `SECURITY_LEVEL` / `SecurityLabel` en `core-kernel`, `MlsPolicyEngine` + `MlsCompartmentRegistry` (bitmasks `bigint`, *fail-closed* en etiquetas mixtas y `declassify()`) en `core-rbac`, y `HardwareAuthService` (`Passkey`/`TPM`/`YubiKey` opcional a elección del usuario + integración CARTA `step_up` + challenge binding + anti-clonación `signCount`) en `core-auth`.
- **Resiliencia Táctica Opt-In:** `DdilOutboxQueue` (caché ordenada con flag `sortDirty`), `computeMissingDeltas` y `BftQuorumEngine` (quórum $2f+1$, aislamiento `tenantId`, anti-*equivocation*, poda acotada `maxRounds`) en `core-p2p`, más `TrafficShaper` (`standard` *zero-copy* / `padded` / `constant-rate`) en `core-transport`.
- **Verificación Formal, Fuzzing y Supply Chain SLSA:** Especificación TLA+ + verificador exhaustivo (`tooling/formal/`, `1,600` estados MLS + `1,280` pares BFT), 4 fuzzers deterministas x `2,500` iteraciones (`tooling/fuzz/`), SBOM CycloneDX 1.5 reproducible (`tooling/supply-chain/generate-sbom.mjs`, hash SHA-256 de todos los `.js` de `dist/`) y workflow `.github/workflows/ci-slsa.yml`.
- **Verificación:** `26` paquetes compilados (`violations=0`), `53/53` pruebas + formal + fuzzing PASS, `npm audit` `0` vulnerabilidades, y prueba de carga dinámica E2E (`load-dynamic-military-grade.mjs`) PASS en `689.67 ms` (PQC KEM P95 `1.29 ms`, HW Auth P95 `0.317 ms`, `heapDelta = +1.54 MB`).

## 2026-12-16 — Integración de 6 PRs apilados a `main` y estabilización de paquetes Nexus (v0.2.0)
- **Integración (`main`):** Integrados los 6 commits de las ramas `gemini/setup-governance`, `gemini/issue-2-profile-tenant-isolation`, `gemini/issue-4-telemetry-span-normalization`, `gemini/issue-7-pqc-support-guard`, `gemini/nexus-telemetry-audit-bridge` y `gemini/nexus-core-sync-lww` (gobernanza GitHub, fixes de seguridad #2/#4/#7, `TelemetryAuditBridge` y 5 nuevos paquetes `level-1`: `core-sync`, `core-security`, `core-memory`, `core-intelligence`, `core-ai`).
- **Estabilización de arquitectura y tipos:** Reemplazadas 14 llamadas directas a `Date.now()`/`new Date()` por `SystemClock` (`@lexsank/core-time`), corregidos 22 errores de tipado estricto (`exactOptionalPropertyTypes` y tipos WebCrypto agnósticos), sincronizado `package-lock.json` para los 5 nuevos workspaces y reparado el bloque YAML de `.github/workflows/ci-quality-gates.yml`.
- **Verificación:** `audit:arch` (`31` paquetes, `violations=0`), `build:v020` y `typecheck` 0 errores, `verify:all` (**53/53** pruebas + invariantes formales + fuzzing PASS) y `npm audit` 0 vulnerabilidades.

## 2026-12-16 — Endurecimiento integral Nexus v0.2.0, optimización HNSW y cierre de Issues #3, #5 y #6
- **Seguridad P0 (`core-security`, `core-sync`, `core-memory`, `core-ai`, `core-intelligence`):** HMAC verificado antes de `revocationOracle` + bloqueo de traversal y `grant.conditions` fail-closed en `SecurityContextEngine`; validación `wrappedDek.tenantId`/`timingSafeEqualHex`/zeroize en `EnvelopeEncryptionEngine`; mutex por tenant y `hexToBytes` estricto en `CryptographicTenantAuditEmitter`; aislamiento `tenantId` en `CoffSecurityEnvelopePackager` y `DxrSecurityIngestPipeline`; clamp anti-overflow en `LockFreeSecurityRingBuffer`; hardening `W3CSecurityContextNormalizer` y `MutualTlsTenantVerifier`; guard `BoundedHlcClock.receive` anti-`NaN` en `core-time`; protección anti-prototype pollution (`Object.create(null)`/`Object.hasOwn`) en `core-sync`, `core-memory` y `core-intelligence`; fix bucle infinito DWRR, deadlock `HALF_OPEN` en `HybridCircuitBreaker`, `sync-throw`/`AbortSignal` en `HedgedInferenceCoordinator`, validación `resumedState` + dedup `PARALLEL_JOIN` en `AgentWorkflowEngine`, y DFS iterativo en `topology-validator`.
- **Rendimiento y compatibilidad:** Reemplazado `sort()+shift()` en HNSW `#searchLayer` por min-heap/max-heap binarios + guard `k=NaN`; añadidos scripts `typecheck` en `core-security`, `core-memory`, `core-intelligence` y `core-ai`; eliminado `localeCompare` en comparadores HLC/CRDT.
- **Issues #3, #5, #6:** Verificación criptográfica/expiración de quote y restricción `allowInsecureHttp` en `TeeEnclaveCustodyAdapter` (#3); binding de `issuedAtIso`/`keyId`/`keyVersion` en `WebhookPayloadSigner` + lock `inFlight` en `NotificationDispatcher` (#5); coalescing de `CREDIT_GRANT` en `MultiplexedSessionDriver` (#6).
- **Verificación:** Nueva suite `scripts/tests/verify-nexus-v020.mjs` integrada en `verify:all`. `audit:arch` (`31` paquetes, `violations=0`), `build:v020` y `typecheck` (36 workspaces) 0 errores, **62/62 pruebas + formal + fuzzing PASS**, y `release:check` PASS.

## 2026-12-28 — Enriquecimiento y sellado de `PolicyDecisionAuditEmitter` (`@lexsank/core-security`)
- **Esquema y contrato (`policy-audit-emitter.ts`):** Ampliado `PolicyDecisionAuditRecord` con `eventType`, `contextDigestHex`, `policyMode`, `cacheHit`, `evaluationDurationUs`, `obligations`, `traceId`, `spanId` y `recordDigestHex`. Añadida interfaz retrocompatible `PolicyDecisionAuditOptions` y conservado `metadata.executionMode` en el sink.
- **Seguridad y causalidad:** Normalización de `roles` (deduplicados y ordenados) antes de `canonicalJson` + `digestHex("SHA-256", ...)` para evitar fuga de PII/contexto en claro; sellado canónico `recordDigestHex` y congelación profunda (`Object.freeze`) en `obligations` y `parameters`; propagación W3C (`traceId`/`spanId`) al `SecurityAuditSink`.
- **Verificación:** `build` y `typecheck` de `@lexsank/core-security` en 0 errores; `scripts/tests/verify-nexus-v020.mjs` **10/10 passed** (incluyendo invariancia de digest, cero fuga de PII y orden causal `HlcStamp`).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-resilience-runtime` (v0.2.0)
- **Especificaciones archivadas:** `docs/specs/core-resilience-v0.2.0.md` y `docs/specs/core-resilience-runtime-matrix.md`.
- **Implementación (`packages/level-1/core-resilience-runtime`):** Separación estricta respetando `@lexsank/core-resilience` (Nivel 0) sin cambios. Añadidos `CircuitBreakerEngine`, `FlowController` (bulkhead por tenant, prioridad e idempotencia en `FlowPermit`), `BackpressureController` (histéresis + 4 estrategias), `RetryOrchestrator` (presupuesto por tenant/global, idempotencia y `computeBackoffMs`/`abortableSleep` de Nivel 0), `RateLimiter` (`TOKEN_BUCKET` y `SLIDING_WINDOW` con claves `canonicalJson`) y `ResiliencePipeline`.
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`32` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-resilience-runtime.mjs` cubriendo `CB-01..07`, `FC-01..06`, `BP-01..06`, `RO-01..06`, `RL-01..06` y pipeline E2E (**7/7 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-observability` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-observability-2026-12-29.md`.
- **Implementación (`packages/level-1/core-observability`):** Cero dependencias externas y cero módulos `node:*`. Incluye `W3CContextPropagator` (`traceparent`/`tracestate`), `CausalTracer`/`ActiveSpan` con `BoundedHlcClock`, `CausalMetricsEngine` (`Counter`/`Gauge`/`Histogram` con límite de cardinalidad), `ObservabilityEventRouter` (`createEventEnvelope`, `redactObject`, `matchesPattern`, contrapresión y aislamiento de fallos) y puertos `SpanExporterPort`, `MetricsSinkPort`, `EventSinkPort`.
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`33` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-observability.mjs` (**4/4 passed**).

## 2026-12-29 — Ampliación de contratos, consenso y race-guard en `@lexsank/core-sync` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-sync-2026-12-29.md`.
- **Implementación aditiva (`packages/level-1/core-sync`):** Sin romper los 16 módulos existentes. Añadidos `errors.ts` (`SyncError`), `contracts.ts` (`VersionVector`, `SyncMutation`, `SyncAck`, `SyncConflict`, `SnapshotRecord`), `ports.ts` (`StateLogPort`, `SyncMutationTransportPort`, `LeasePort`, `SnapshotPort`), `version-vector.ts` (anti-prototype pollution), `conflict-resolver.ts` (`LWW_HLC`, `EXPLICIT_REJECT`, `MERGE_REDUCER`), `race-guard.ts` (`FencingTokenGuard`, `checkExpectedRevision`, `MutationDeduplicator`, `verifyMutationPayloadHash`) y `sync-engine.ts` (`SyncEngine` con `BoundedHlcClock` y reintentos vía `@lexsank/core-resilience`).
- **Verificación:** `build:v020`, `typecheck`, `audit:arch` (`33` paquetes, `violations=0`), `verify-sync-contracts.mjs` y `verify-nexus-v020.mjs` en verde.

## 2026-12-29 — Ampliación aditiva de `@lexsank/core-ai` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-ai-2026-12-29.md`.
- **Implementación aditiva (`packages/level-1/core-ai`):** Sin romper los 9 módulos existentes. Añadidos `errors.ts` (`AiError`), `contracts.ts` (`ModelProviderPort`, `ToolDefinition`, `ToolPolicyPort`, `AiStreamEvent`), `prompts/prompt-registry.ts` (interpolación en una sola pasada y `templateHash` SHA-256 canónico), `orchestrator/model-orchestrator.ts` (enrutamiento por capacidades, fallback y backoff vía Nivel 0), `streaming/stream-pipeline.ts` (`collectStream` con secuencia monótona y `maxBufferedEvents`), `tools/tool-registry.ts` (`PatternIndex`) y `tools/safe-tool-runner.ts` (anti-`__proto__`, límites de payload/pasos, timeout por herramienta, idempotencia y `redactObject`).
- **Verificación:** `build:v020`, `typecheck`, `audit:arch` (`33` paquetes, `violations=0`), `verify-ai-runtime.mjs` (**4/4 passed**) y `verify-nexus-v020.mjs` (**10/10 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-scheduler` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-scheduler-2026-12-29.md`.
- **Implementación (`packages/level-1/core-scheduler`):** Cero deps externas, cero `node:*`. Incluye `SchedulerError`, contratos `JobStorePort`/`RetryPolicy`/`ScheduledJobRecord`, máquina de estados (`state-machine.ts`), `DeterministicJobQueue` (`priority desc, runAtMs asc, sequence asc, jobId asc`), `planNextRetry` (reutilizando `computeBackoffMs` de Nivel 0), `InMemoryJobStore` (CAS + idempotencia por tenant) y `DeterministicScheduler` (`schedule`, `tick`, `claimNext`, `complete`, `fail`, `recoverExpiredLeases`, `cancel`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`34` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-scheduler.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-config` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-config-2026-12-29.md`.
- **Implementación (`packages/level-1/core-config`):** Cero deps externas, cero `node:*`. Incluye `ConfigError`/`ConfigSchema`/`ResolvedConfig`, `resolveEnvironment`, `mergeConfigLayers` (precedencia determinista + bloqueo anti-prototype pollution), `validateAndCoerceConfig` (coerción explícita + `deepFreeze`), `redactConfig` (`secret: true` + `PatternIndex` + `redactObject`) y `loadConfig` (`ClockProvider`, `AbortSignal`, `digestHex` SHA-256 canónico).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`35` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-config.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-worker` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-worker-2026-12-29.md`.
- **Implementación (`packages/level-1/core-worker`):** Cero deps externas, cero `node:*`. Incluye `WorkerError`, contratos (`ResourceBudget`, `IsolationPolicy`, `WorkerRuntimeAdapter`, `WorkerTaskEnvelope`, `WorkerHealthSnapshot`), `WorkerLifecycleMachine`, validadores de políticas y medición UTF-8 canónica (`policy.ts`), y `WorkerSupervisor` (concurrencia, idempotencia por tenant, `PatternIndex`, timeouts con limpieza `finally`, backoff/reintentos vía Nivel 0 y eventos redactados).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`36` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-worker.mjs` (**2/2 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-schema` (v0.2.0)
- **Especificaciones archivadas:** `docs/specs/core-schema-plan-2026-12-29.md` y `docs/specs/core-schema-arch-2026-12-29.md`.
- **Implementación (`packages/level-1/core-schema`):** Cero deps externas, cero `node:*`. Incluye `SchemaValidationError`, `validateSchema` (`string`, `number`, `boolean`, `null`, `literal`, `array`, `object` con `reject|strip|passthrough`, `union` discriminada, `nullable`, guardas anti-`__proto__`, anti-ciclos `WeakSet` y cotas anti-DoS), `serializeContract`/`deserializeContract` canónicos y `SchemaRegistry` (`checkSchemaCompatibility` + evolución BFS encadenada).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`37` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-schema.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-access` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-access-2026-12-29.md`.
- **Implementación (`packages/level-1/core-access`):** Cero deps externas, cero `node:*`. Incluye `AccessError`, `assertTenantIsolation` (anti-spoofing cross-tenant), `evaluateAllConditions` (ABAC puro sin `eval`), `AccessDecisionCache` (`LruTtlCache` + `canonicalJson` por tenant/epoch/versión), `emitAccessAudit` (`redactObject` + SHA-256 `payloadHashHex`) y `RealTimePolicyEngine` (`deny-overrides`, `fail-closed`, `matchesPattern` anti-ReDoS y expiración vía `ClockProvider`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`38` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-access.mjs` (**2/2 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-transformation` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-transformation-2026-12-29.md`.
- **Implementación (`packages/level-1/core-transformation`):** Cero dependencias (`dependencies: {}`), cero `node:*`. Incluye `createPipeline` (inmutable, `fail-fast`/`collect-errors`), `safeClone`/`deepFreeze` (anti-ciclos y anti-`__proto__`), `mapSchema`, `normalizeValue`, `allOfRules`/`anyOfRules` y type guards puros.
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`39` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-transformation.mjs` (**2/2 passed**).

## 2026-12-29 — Ampliación aditiva de `@lexsank/core-transport` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-transport-2026-12-29.md`.
- **Implementación aditiva (`packages/level-1/core-transport`):** Sin romper módulos existentes. Añadidos `ports.ts` (`ProtocolId`, `ChannelError`, `TransportAdapter`), `router.ts` (`TransportRouter` aislado por tenant con `PatternIndex` anti-ReDoS), `crypto-channel.ts` (`EncryptedChannel` `AES-256-GCM`, IV 96b, AAD binding, anti-replay `LruTtlCache` y `zeroize()` al cerrar) y `transport-engine.ts` (`MultiProtocolTransportEngine` con fallback y reintentos vía Nivel 0).
- **Verificación:** `build:v020`, `typecheck`, `audit:arch` (`39` paquetes, `violations=0`), `verify-transport-extensions.mjs` (**2/2 passed**) y `verify-p2p-transport.mjs` (**5/5 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-coordination` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-coordination-2026-12-29.md`.
- **Implementación (`packages/level-1/core-coordination`):** Cero deps externas, cero `node:*`. Incluye `CoordinationError`, contratos (`Lease`, `DistributedLockProvider`, `LeaderElector`, `ConsensusProposal`, `ConsensusTransport`), `InMemoryLockProvider` (fencing tokens `bigint` monotónicos, expiración determinista y cota `maxLocks`), `TermLeaderElector` (`FOLLOWER`/`CANDIDATE`/`LEADER`, `observeTerm` step-down) y `LightweightConsensus` (quórum mayoría simple, deduplicación por `voterId`, `payloadDigestHex` SHA-256 canónico).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`40` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-coordination.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-graph` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-graph-v2-2026-12-29.md`.
- **Implementación (`packages/level-1/core-graph`):** Cero deps externas, cero `node:*`. Incluye `GraphError`, `DEFAULT_GRAPH_BOUNDS` (`maxDepth: 64`, `maxNodes: 10000`, `maxEdges: 50000`, `timeoutMs: 200`), y `DirectedGraph` (`topologicalSort` Kahn con detección de ciclos, `traceLineage` upstream/downstream acotado con `ClockProvider` y `AbortSignal`, y `serialize` con `canonicalJson` + SHA-256 `digestHex`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`41` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-graph.mjs` (**2/2 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-policy` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-policy-v2-2026-12-29.md`.
- **Implementación (`packages/level-1/core-policy`):** Cero deps externas, cero `node:*`. Incluye `PolicyError`, `DEFAULT_POLICY_SANDBOX` (`maxDepth: 32`, `maxNodes: 2048`, `maxSteps: 10000`, `maxRulesEvaluated: 500`, `timeoutMs: 50`), `validateExprSafety` (anti-`__proto__`), `compilePolicy` (ordenamiento canónico + SHA-256 `digestHex` vía `@lexsank/core-crypto`) y `evaluatePolicy` (concreta y simbólica parcial con `unknownPaths`/`residualCondition`, `deny-overrides`/`allow-overrides`/`first-applicable` y `obligations`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`42` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-policy.mjs` (**2/2 passed**).

## 2026-12-29 — Ampliación aditiva de `@lexsank/core-crypto` (Nivel 0, v0.2.0)
- **Especificación archivada:** `docs/specs/core-crypto-2026-12-29.md`.
- **Implementación aditiva (`packages/level-0/core-crypto/src/symmetric-kdf.ts`):** Cero deps externas, puro WebCrypto. Añadidos `DEFAULT_CRYPTO_BOUNDS` (`maxPayloadBytes: 10 MiB`, `maxKdfMemoryKiB: 64 MiB`, `maxKdfIterations: 10`, `timeoutMs: 500`), `CryptoOperationContext`, `hashBounded`, `encryptAesGcm`/`decryptAesGcm` (con `AAD` opcional, IV 96b y `zeroizeBytes` en `finally`) y `deriveHkdfSha256`.
- **Verificación:** `build:v020`, `typecheck`, `audit:arch` (`42` paquetes, `violations=0`) y `verify-crypto-extensions.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-eval` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-eval-2026-12-29.md`.
- **Implementación (`packages/level-1/core-eval`):** Cero deps externas, cero `eval`/`new Function`. Incluye `EvalError`, `DEFAULT_EVAL_BOUNDS` (`maxDepth: 32`, `maxNodes: 1024`, `maxSteps: 10000`, `maxScriptBytes: 65536`, `timeoutMs: 50`), parser descendente recursivo (`parseExpression`) bloqueando globales/prototipos (`__proto__`, `constructor`, `prototype`, `globalThis`, `process`, `eval`, `Function`) y evaluador determinista (`evaluateExpression`/`evaluateAst`) con funciones puras monetarias (`round2`, `iva16`, `toBcv`, `min`, `max`, `abs`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`43` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-eval.mjs` (**2/2 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-store` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-store-2026-12-29.md`.
- **Implementación (`packages/level-1/core-store`):** Cero deps externas, cero `node:*`. Incluye `StoreError`, `DEFAULT_STORE_BOUNDS` (`maxRecordBytes: 1 MiB`, `maxBatchOps: 500`, `maxQueryLimit: 1000`, `walFlushIntervalMs: 100`, `queryTimeoutMs: 2000`) e `InMemoryCoreStore` (OCC `version`, `etag` SHA-256 vía `@lexsank/core-crypto`, WAL append-only, Outbox, índices secundarios deterministas y rollback atómico).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`44` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-store.mjs` (**1/1 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-stream` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-stream-2026-12-29.md`.
- **Implementación (`packages/level-1/core-stream`):** Cero deps externas, cero `node:*`. Incluye `StreamError`, `DEFAULT_STREAM_BOUNDS` (`defaultHighWaterMark: 256`, `defaultLowWaterMark: 64`, `maxSubscribers: 64`, `maxChunkBytes: 256 KiB`, `flushTimeoutMs: 1000`), operadores perezosos (`createChunkStream`, `mapStream`, `filterStream`, `batchStream`, `takeStream`) y `StreamMulticast` con aislamiento de errores y límite de suscriptores.
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`45` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-stream.mjs` (**2/2 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-hardware` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-hardware-2026-12-29.md`.
- **Implementación (`packages/level-1/core-hardware`):** Cero deps externas, cero `node:*`. Incluye `HardwareError`, `DEFAULT_HARDWARE_BOUNDS`, contratos multiplataforma (`windows`/`linux`/`android`/`mikrotik`/`sbc`), `selectOptimalAccelerator` (AI/NPU, video codecs, VRAM), `PeripheralRegistry` (diff hotplug y redacción de `busPath`) y `evaluateHardwareGovernance` (`allow`/`throttle`/`fallback_cpu`/`deny` con protección térmica, batería y vendors denegados).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`46` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-hardware.mjs` (**3/3 passed**).

## 2026-12-29 — Nuevo paquete Nivel 1 `@lexsank/core-opt` (v0.2.0)
- **Especificación archivada:** `docs/specs/core-opt-2026-12-29.md`.
- **Implementación (`packages/level-1/core-opt`):** Cero deps externas, cero `node:*`. Incluye `OptError`, `DEFAULT_MCU_PROFILES` (`mcu-avr`, `mcu-arm`, `mcu-esp32`, `router-embedded`, `sbc`, `edge-generic`), `FixedBufferPool` (bloques preasignados, liberación idempotente y `zeroize`), `computeHeapFragmentationPct` y `evaluateDegradationPlan` (stack guard → `safe-mode`, fragmentación/heap → `nominal`/`throttled`/`compressed`/`shedding`/`safe-mode`).
- **Gobernanza y pruebas:** Registrado en `scripts/audit-governance.mjs` (`47` paquetes, `violations=0`), `package.json` (`build:v020`, `verify:all`) y suite `scripts/tests/verify-opt.mjs` (**2/2 passed**).

## 2026-12-29 — Hardening P0/P1, Optimización de Colas y Validación Colab (Linux)
- **Seguridad (`3c6e292`):** Promovidos `safeJsonReviver` y `compareLex` a `@lexsank/core-canonical`; `timingSafeEqualHex` + `safeJsonReviver` en `core-sync/cold-recovery.ts`, `core-schema`, `core-auth` y `core-transport`; 8 reemplazos de `localeCompare`; `AbortSignal` + motivo DLQ en `SiemCoffForwarderEngine`; `package-lock.json` sincronizado y SBOM regenerado.
- **Rendimiento (`dae2e3e`):** `binary min-heap` en `DeterministicJobQueue`, cursor `head++` en `DirectedGraph`, drenado por lotes seguro ante re-entrancia en `ObservabilityEventRouter` y compactación amortizada en `BackpressureController`.
- **Pruebas y paridad cruzada (`60650ce`, `d31a31d`, `d03ad12`, `aa35d61`, `8f08151`, `51ff2b3`):** Suites `stress-redteam-hardening.mjs` (16/16 PASS; soak `33.85M ops` en Colab Linux, `heapDelta = -2.59 MB`), `stress-break-limits.mjs` (10 probes; `72.96M ops` en 4 núcleos), `verify-isolation-matrix.mjs` (`0` violaciones, `100%` subproceso aislado, `6/6 combos`), notebook `tooling/benchmarks/LEXSANK_SDK_Colab_T4_Benchmark.ipynb`, y reportes archivados en `docs/` y Google Drive (`lexsank_nexus`).

## 2026-12-29 — Release `v0.3.0` (6 paquetes nuevos + suites industriales/KAT/ASVS + soak 5 min)
- **CI y benchmarks (`5d65392`):** `npm run verify:full` integrado en `.github/workflows/ci-slsa.yml` y `scripts/tests/bench-sockets-loopback-gc.mjs` (TCP loopback `11,672 msg/s`, `100%` entrega, `heapDelta = +0.47 MB`; WS burst `31,046 msg/s`).
- **Nuevos paquetes `level-1` (`58f2321`, `c2e0e0f`, `02b5134`):** `@lexsank/core-safety`, `@lexsank/core-testing`, `@lexsank/core-i18n`, `@lexsank/core-feature-flags`, `@lexsank/core-net` y `@lexsank/core-gpu`.
- **Suites de aseguramiento (`8e4757d`, `daa9a55`, `1732aa4`, `cefa793`, `00103c2`):** `verify-industrial-qa.mjs` (`7/7`), `verify-high-assurance.mjs` (`6/6`), `verify-compliance-controls.mjs` (`4/4`), `verify-crypto-kat.mjs` (`4/4`: NIST SHA-256, RFC 5869 HKDF, AES-256-GCM, PoR Merkle), `verify-asvs-enterprise.mjs` (`5/5`), redacción PCI/HIPAA/FERPA en `core-canonical`, y `.github/workflows/sast-codeql.yml`.
- **Ejecución unificada y tag (`835f9e6`, tag `v0.3.0`):** `run-unified-suite.mjs` (`9/9 PASS`, soak aleatorio `300 s`, `2,985,676 ops`, `905` ciclos AES-GCM, `0` errores, Heap `5.79 → 6.02 MB`). Reporte en `docs/REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md`.

## 2026-12-29 — Release `v0.3.1` (10 adaptadores de Nivel 2, 63 paquetes totales)
- **Nuevos adaptadores (`6a57190`, `afd7863`, `d2d3742`, `1577781`, `dbe673d`, `2a3edac`, tag `v0.3.1`):**
  - `@lexsank/adapter-gpu-webgpu` (`GpuBackendPort` + `CpuFallbackPort` + presupuesto VRAM).
  - `@lexsank/adapter-telemetry-otlp-http` (`TelemetryTransportPort` HTTPS + `HostPacingGuard`).
  - `@lexsank/adapter-storage-indexeddb` (persistencia offline aislada por `tenantId:namespace:key`).
  - `@lexsank/adapter-ai-gemini`, `@lexsank/adapter-ai-ollama`, `@lexsank/adapter-ai-openai-compat` (`ModelProviderPort` resiliente).
  - `@lexsank/adapter-http-health` (`/api/v1/health` y `/api/v1/telemetry` con `no-store, private`).
  - `@lexsank/adapter-webhook-hmac` (HMAC-SHA256 + anti-replay + `timingSafeEqualHex`).
  - `@lexsank/adapter-http-client` (coalescing de `GET`, `Idempotency-Key`, pacing, jitter determinista).
  - `@lexsank/adapter-secrets-env` (leases en memoria con TTL y zeroizado automático).
- **Verificación:** `npm audit: 0`, `build:v020` OK, `verify-isolation-matrix.mjs` (`staticViolations=0 | standalone=63/63 | combos=6/6`), SBOM `69` componentes.

## 2026-12-31 — Fase 0 (`tsconfig.build.json`) + `@lexsank/core-hw-router` (v0.3.2, 68 paquetes SDK)
- **Build optimizado (`tsconfig.build.json`):** Generado archivo raíz con `68` referencias topológicas (`6 level-0 + 46 level-1 + 16 adapters`) y script `"build:sdk": "tsc -b tsconfig.build.json"` en `package.json`.
- **Nuevo paquete Nivel 1 (`packages/level-1/core-hw-router`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride` activos. Incluye `errors.ts`, `types.ts`, puertos (`BackendProbePort`, `ThermalSensorPort`, `ExecutorPort`), `BackendRegistry` (deduplicación `sharedPoolId` para memoria unificada Apple M2), `HealthTracker` (circuit breaker `3` fallos/`60s`, backoff `15s→60s→300s`, probe `half_open` único), `computeBackendScore`/`rankCandidates`, `ThermalGovernor` (histéresis asimétrica, `minDwellMs=15s`, `skinTempC`, override `hardwareThrottling`), `planThermalMitigation`, `buildFallbackChain` y `DynamicBackendRouter`.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores), `Governance Audit: 68 packages checked | violations=0`, `scripts/tests/verify-hw-router.mjs` (**6/6 grupos PASS**).

## 2026-12-31 — `@lexsank/core-asr` (v0.3.2, 69 paquetes SDK)
- **Nuevo paquete Nivel 1 (`packages/level-1/core-asr`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride` activos. Incluye `errors.ts` (`createAsrError` redactado), `types.ts` (`AudioChunkInput`, `DEFAULT_ASR_AUDIO_BOUNDS`, `AsrTranscriptEnvelope`, `HlcStamp`), `schemas.ts` (`ASR_SCHEMA_VERSION = 1`, `validateAsrTranscriptResultV1`, `parseAsrEnvelopeJson` con bloqueo anti-prototype pollution y `safeJsonReviver`), `features.ts` (`negotiateCapabilities` en modos `strict`/`optional`), puertos (`AsrBackendPort`, `VadPort`, `LanguageIdPort`, `ModelLoaderPort`, `AsrTelemetryPort`) y `AsrEngine` (máquina de estados, gateo estricto `VAD → LID → ASR`, límites PCM, `digestHex` SHA-256 canónico y `zeroize` en `reset()`/`dispose()`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores), `Governance Audit: 69 packages checked | violations=0`, `scripts/tests/verify-asr.mjs` (**3/3 grupos PASS**).

## 2026-12-31 — Cierre de Fase 1 L1: `@lexsank/core-slm` y `@lexsank/core-vlm` (v0.3.2, 71 paquetes SDK)
- **Nuevo paquete Nivel 1 (`packages/level-1/core-slm`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride`. Incluye `SLM_MODEL_PROFILES` (`qwen3`, `gemma3`, `smollm3`, `phi4_mini`), contratos de prompt/mensajes/herramientas/reasoning (`prompt.ts`), eventos de streaming con canales separados `reasoning`/`content` (`stream.ts`), telemetría/presupuestos (`telemetry.ts`), `negotiateSlmCapabilities`, `validateSlmPromptRequest`/`parseSlmPromptJson` (anti-prototype pollution), puertos IoC y `SlmEngine` (gate de integridad, límite de contexto, abort térmico crítico y digest SHA-256 canónico).
- **Nuevo paquete Nivel 1 (`packages/level-1/core-vlm`):** Cero deps externas, cero `node:*`, flags estrictos. Incluye tipos canónicos (`VlmPromptEnvelope`, `NormalizedBBox`, `PixelBBox`, `VlmDetection`, `VlmOcrBlock`, `VlmResourceTelemetry`, `VlmStreamEnvelope`), utilidades espaciales puras (`validateNormalizedBBox`, `toPixelBBox`, `fromPixelBBox`, `computeIoU`, `applyNms` determinista con `compareLex`), puertos IoC y `VlmEngine` (validación de task/dimensiones, presupuestos RAM/VRAM/térmico, monotonicidad de `seq`, redacción de telemetría y `zeroize` de bytes sensibles).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `71` referencias), `Governance Audit: 71 packages checked | violations=0`, `verify-slm.mjs` (**4/4 PASS**) y `verify-vlm.mjs` (**2/2 PASS**).

## 2026-12-31 — Fase 2 L2: `adapter-tinyasr`, `adapter-local-slm` y `adapter-local-vlm` (v0.3.2, 74 paquetes SDK)
- **Nuevos adaptadores Nivel 2 (`packages/adapters/*`):** Cero deps externas, cero acoplamiento entre hermanos L2, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride`.
  - `@lexsank/adapter-tinyasr` (`packages/adapters/tinyasr`): `ModelIntegrityVerifier`/`verifyModelBytes` (SHA-256 + `timingSafeEqualHex` + `zeroize`), `SileroVadRunner` (histéresis `minSpeechMs`/`hangoverMs`) y `TinyAsrAdapter` (`normalizePcmToFloat32`, `wasm`/`native` vía bridge).
  - `@lexsank/adapter-local-slm` (`packages/adapters/local-slm`): `parseGgufHeader` (v2/v3 con cotas anti-OOM), `estimateKvCacheBytes` (`f16`/`q8_0`/`q4_0` + ventana deslizante Gemma 3), `LocalSlmModelLoader` (SHA-256 + `zeroize`) y `LocalSlmAdapter`.
  - `@lexsank/adapter-local-vlm` (`packages/adapters/local-vlm`): `normalizeBBox` (inversión de `letterboxPad`), `parseFlorence2LocBBox` (`<loc_0>..<loc_999>`), `LocalVlmModelLoader` (SHA-256 + `zeroize`) y `LocalVlmAdapter`.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `74` referencias), `Governance Audit: 74 packages checked | violations=0`, `verify-adapter-tinyasr.mjs` (**3/3**), `verify-adapter-local-slm.mjs` (**3/3**) y `verify-adapter-local-vlm.mjs` (**3/3**).

## 2026-12-31 — Fase 3 L1: `@lexsank/core-mcp` y `@lexsank/core-ssh` (v0.3.2, 76 paquetes SDK)
- **Nuevo paquete Nivel 1 (`packages/level-1/core-mcp`):** Cero deps externas, cero `node:*`. Incluye `MCP_SCHEMA_VERSION = 1`, `createMcpError` redactado, `validateJsonAgainstSchema` (anti-prototype pollution), `ToolRegistry`/`ResourceRegistry`/`PromptRegistry` deterministas, `buildContextEnvelope` (prioridad + presupuesto + redacción) y `McpEngine`.
- **Nuevo paquete Nivel 1 (`packages/level-1/core-ssh`):** Cero deps externas, cero `node:*`. Incluye `DEFAULT_SSH_ALGORITHMS` (sin SHA-1/CBC/compresión), `validateSshBanner`, `negotiateAlgorithms`, `validateOpenSshCertificate`, `SshChannelManager` (control de ventana/flujo) y `ForwardPolicyEngine` (`deny-overrides`, *fail-closed* con `matchesPattern` anti-ReDoS), más puertos IoC (`SshTransportPort`, `SshKeyProviderPort`, `SshHostKeyVerifierPort`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `76` referencias), `Governance Audit: 76 packages checked | violations=0`, `verify-mcp.mjs` (**3/3 PASS**) y `verify-ssh.mjs` (**3/3 PASS**).

## 2026-12-31 — Fase 4 L2 (Oleada A Redes): `mikrotik`, `ubiquiti`, `netflow`, `gnmi` (v0.3.2, 80 paquetes SDK)
- **Nuevos adaptadores Nivel 2 (`packages/adapters/*`):** Cero deps externas, cero acoplamiento entre hermanos L2.
  - `@lexsank/adapter-mikrotik`: implementa `DeviceControlPort` (`core-control-plane`), guardrails de vendor/plataforma y parser pasivo `parseMndpPacket` (UDP 5678).
  - `@lexsank/adapter-ubiquiti`: implementa `DeviceControlPort`, guardrails de vendor/plataforma y parser pasivo `parseUbntDiscoveryPacket` (UDP 10001).
  - `@lexsank/adapter-netflow` (`t555`): `NetFlowTemplateCache` (TTL 30m, allowlist de exportadores, normalización de flujos por `samplingRate`).
  - `@lexsank/adapter-gnmi` (`t556`): `GnmiTelemetryProcessor` (`normalizeYangPath`, deduplicación `ON_CHANGE`, tasas monotónicas `ratePerSec`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `80` referencias), `Governance Audit: 80 packages checked | violations=0`, `verify-wave-a-net.mjs` (**4/4 PASS**).

## 2026-12-31 — Fase 5a L1 (Oleada C Cimientos): `world-frames`, `global-state`, `entities-characters`, `net-sync` (v0.3.2, 84 paquetes SDK)
- **Nuevos paquetes Nivel 1 (`packages/level-1/*`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride`.
  - `@lexsank/core-world-frames`: `GENRE_FRAME_PROFILES` (`fps`/`mmorpg`/`isometric_2d`/`adventure`), `rebaseFloatingOrigin`, `CellStreamingScheduler` (histéresis `unloadRadius > loadRadius`) y puertos IoC.
  - `@lexsank/core-global-state`: `SchemaMigrationRegistry` y `GlobalStateEngine` (OCC `expectedVersion`, idempotencia, HLC y ETag SHA-256 canónico).
  - `@lexsank/core-entities-characters`: `evaluateAttributeFp` (punto fijo `FIXED_SCALE=10_000`), `RolePolicyEngine` (herencia acotada + `matchesPattern`) y `MultiscaleEntityManager` (DAG sin ciclos).
  - `@lexsank/core-net-sync`: `FixedTickScheduler`, `SnapshotRingStore` (ring buffer con `digestHex` + `timingSafeEqualHex` + `zeroize`) y `computeCanonicalStateDigest`.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `84` referencias), `Governance Audit: 84 packages checked | violations=0`, `verify-phase-5a.mjs` (**4/4 PASS**).

## 2027-01-01 — Seguridad (`ws`) + Fase 5b L1 (Simulación/IA): `agent-ai`, `vehicles`, `weather-atmosphere`, `cinematics-camera` (v0.3.2, 88 paquetes SDK)
- **Seguridad:** Ejecutado `npm audit fix` remediando CVE HIGH en `ws@8.23.2` (vía `happy-dom`); `npm audit --audit-level=high`: **0 vulnerabilidades**.
- **Nuevos paquetes Nivel 1 (`packages/level-1/*`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride`, `Result<T, E>` y determinismo en punto fijo.
  - `@lexsank/core-agent-ai`: HDT/BT (`createSelectorNode`, `createSequenceNode`, `createUtilityNode`, `evaluateDecisionTree`), Flow Fields (`buildFlowField`, `sampleFlowVectorBilinear`, `FlowFieldCache` con `LruTtlCache` + `digestHex` + `zeroize`) y `computeCinematicSteering`.
  - `@lexsank/core-vehicles`: `selectSimulationLod`, `stepVehicleKinematics` (punto fijo `FIXED_SCALE=10_000`) y `DynamicMountGraph` (DAG acíclico, escala e idempotencia).
  - `@lexsank/core-weather-atmosphere`: `computeAstronomicalState` (sol, luna, estaciones, eclipses) y `WeatherAtmosphereEngine` (ticks monotónicos, hash SHA-256 canónico determinista).
  - `@lexsank/core-cinematics-camera`: `interpolateCameraPose`, `validateShotKeyframes` y `CinematicSequenceController` (FSM de secuencia + `frameDigestHex` SHA-256).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `88` referencias), `Governance Audit: 88 packages checked | violations=0`, `verify-phase-5b.mjs` (**4/4 PASS**).

## 2027-01-01 — Fase 5c L1 (RPG/Economía/Narrativa/Diagnóstico): 6 paquetes (v0.3.2, 94 paquetes SDK)
- **Nuevos paquetes Nivel 1 (`packages/level-1/*`):** Cero deps externas, cero `node:*`, `noUnusedLocals`/`noUnusedParameters`/`noImplicitOverride`, `Result<T, E>` y determinismo en punto fijo.
  - `@lexsank/core-items-economy`: `applyDurabilityWear`, `repairItem`, `computeDynamicValueMinor` y `EconomyLedgerEngine` (doble entrada `bigint`, idempotencia y `receiptDigestHex` SHA-256).
  - `@lexsank/core-loot-requirements`: `rollLootDeterministic` (pesos enteros + *hard pity*) y `evaluateRequirementAst` (AST booleano acotado, *fail-closed*).
  - `@lexsank/core-quests-progression`: `validateQuestDag`, `transitionQuestState`, `applyQuestEvent` (`matchesPattern`) y `computeLevelFromXp`.
  - `@lexsank/core-events-achievements`: `TemporalEventScheduler` y `AchievementUnlockLedger` (idempotente + `equipTitle`).
  - `@lexsank/core-dialogue-narrative`: `evaluateConditionAst` (local/global acotado) y `selectDialogueChoice`.
  - `@lexsank/core-telemetry-diagnostics`: `evaluateSlo`, `FixedPointRingBuffer` (`zeroize`) y `TelemetryDiagnosticsService` (redacción `redactObject` + `digestHex`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `94` referencias), `Governance Audit: 94 packages checked | violations=0`, `verify-phase-5c.mjs` (**6/6 PASS**).

## 2027-01-01 — Fase 6 (`@lexsank/core-gpu` RT/BVH & Post-Processing) + SBOM (94 paquetes SDK)
- **Expansión `@lexsank/core-gpu`:**
  - `src/index.ts`: extendido `GpuErrorCode` con `GPU_RT_UNSUPPORTED`, `GPU_BVH_BUILD_FAILED`, `GPU_SBT_INVALID`, `GPU_DENOISER_FAILED`.
  - `src/raytracing.ts`: descriptores `BLAS`/`TLAS`, `shouldRebuildBvh` (umbral `+25%`), `validateTlasDescriptor` y puertos IoC (`AccelerationStructurePort`, `RayTracingPipelinePort`, `DenoiserPort`).
  - `src/post-processing.ts`: operadores HDR, `PostProcessingPipelineConfig`, `validatePostProcessingConfig` y `estimatePostProcessingVramBytes`.
- **Verificación y supply chain:** `verify-gpu.mjs` (**2/2 PASS**), `npx tsc -b tsconfig.build.json` (`0` errores), `Governance Audit: 94 packages checked | violations=0`, `SBOM Generated: components=100 -> .antigravity/sbom.cdx.json`, `release-check` **PASS**.

## 2027-01-01 — Adaptadores GPU RT L2 (`gpu-vulkan`, `gpu-metal`, `gpu-cuda`) (v0.3.2, 97 paquetes SDK)
- **Nuevos adaptadores Nivel 2 (`packages/adapters/*`):** Cero deps externas, cero acoplamiento entre hermanos L2; implementan `AccelerationStructurePort`, `RayTracingPipelinePort` y `DenoiserPort` (`@lexsank/core-gpu`):
  - `@lexsank/adapter-gpu-vulkan`: validación de capacidades `VK_KHR_acceleration_structure` / `ray_tracing_pipeline` / `ray_query`.
  - `@lexsank/adapter-gpu-metal`: memoria unificada y degradación automática bajo `isThermalThrottled` (`maxBounces <= 1`, `samplesPerPixel = 1`).
  - `@lexsank/adapter-gpu-cuda`: puente OptiX (`GAS`/`IAS`, `optixLaunch`, `optixDenoise`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `97` referencias), `Governance Audit: 97 packages checked | violations=0`, `verify-gpu-rt-adapters.mjs` (**3/3 PASS**), `SBOM Generated: components=103`.

## 2027-01-01 — Inicio Capa L3 (`LexSank Nexus`): `@lexsank/nexus-gpu-orchestrator` (v0.3.3)
- **Nueva raíz de composición L3 (`packages/level-3/nexus-gpu-orchestrator`):** Compone `@lexsank/core-gpu` + `@lexsank/core-hw-router` + `@lexsank/core-time` + `@lexsank/core-canonical` + `@lexsank/core-kernel` con adaptadores RT L2 inyectados.
- **Capacidades:** failover entre backends (`vulkan` → `metal` → `cuda`), adaptación térmica (`nominal`/`elevated`/`throttled`/`emergency`), reserva/liberación determinista de VRAM HDR y telemetría redactada.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `98` referencias), `Governance Audit: 97 packages checked | violations=0`, `verify-nexus-l3.mjs` (**PASS**).

## 2027-01-01 — Capa L3 (`LexSank Nexus`): `@lexsank/nexus-world-runtime` (v0.3.3)
- **Nueva raíz de composición L3 (`packages/level-3/nexus-world-runtime`):** Compone `core-world-frames`, `core-net-sync`, `core-weather-atmosphere`, `core-vehicles`, `core-cinematics-camera` y `core-telemetry-diagnostics` con bucle determinista de paso fijo, selección LOD, digest SHA-256 canónico y telemetría redactada.
- **Workspaces:** `npm install --no-audit --no-fund` sincronizó los `15` enlaces de workspace nuevos en `package-lock.json`.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `99` referencias), `Governance Audit: 97 packages checked | violations=0`, `verify-nexus-world.mjs` (**PASS**).

## 2027-01-01 — Capa L3 (`LexSank Nexus`): `@lexsank/nexus-rpg-runtime` (v0.3.3, 100 referencias `tsc -b`)
- **Nueva raíz de composición L3 (`packages/level-3/nexus-rpg-runtime`):** Compone `core-dialogue-narrative`, `core-quests-progression`, `core-loot-requirements`, `core-items-economy`, `core-events-achievements` y `core-entities-characters` con flujo E2E determinista (diálogo → misión → botín → transferencia `bigint` idempotente → logro → `outcomeDigestHex`).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `100` referencias), `Governance Audit: 97 packages checked | violations=0`, `verify-nexus-rpg.mjs` (**PASS**).

## 2027-01-01 — Release `v0.4.0`: `@lexsank/nexus-ai-edge-runtime` (4 raíces L3, 101 referencias `tsc -b`)
- **Nueva raíz de composición L3 (`packages/level-3/nexus-ai-edge-runtime`):** Compone `core-asr`, `core-slm`, `core-vlm`, `core-hw-router` y `core-mcp` con gobernanza térmica adaptativa (`nominal`/`elevated`/`throttled`/`emergency`), redacción `redactObject` y `auditDigestHex` SHA-256.
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores, `101` referencias), `Governance Audit: 97 packages checked | violations=0`, `verify-nexus-ai-edge.mjs` (**PASS**).

## 2027-01-01 — Endurecimiento Estricto Global (`tsconfig.base.json`) y Gobernanza L3 (101 paquetes)
- **Strictness global:** Activados `noUnusedLocals: true`, `noUnusedParameters: true` y `noImplicitOverride: true` en `tsconfig.base.json` para los `101` paquetes del monorepo.
- **Limpieza retrocompatible (3 hallazgos):**
  - `packages/level-1/core-coordination/src/leader-election.ts`: removido campo privado `clock` no usado (conservada opción pública `options.clock`).
  - `packages/level-1/core-gpu/src/index.ts`: `GpuComputeTask<TInput, _TOutput = unknown>` (conservada compatibilidad de 2 parámetros genéricos).
  - `packages/level-1/core-resilience-runtime/src/circuit-breaker.ts`: removido import `ok` sin usar.
- **Gobernanza L3 (`scripts/audit-governance.mjs`):** Extendida auditoría de higiene (ESM, `exports`, header LexSank, cero `any`/`@ts-ignore`/`catch {}`/`Date.now()`) a `packages/level-3/*` (permitiendo composición L1↔L1).
- **Verificación:** `npx tsc -b tsconfig.build.json` (`0` errores), `Governance Audit: 101 packages checked | violations=0`, `release-check` **PASS**.

## 2027-01-01 — Auditoría Forense, P1/P2 DRY, Shift-Left y Documentación (`v0.4.0`+)
- **P1 rendimiento/seguridad (`47304c3`):** cursores `head++` en `core-bus/reactive-bus.ts`, `core-intelligence/topology-validator.ts`, `core-schema/evolution.ts`; guardas anti-prototype-pollution en `w3c-propagator.ts`, `core-config/redactor.ts` y `validator.ts`; `timingSafeEqualHex` en `core-sync/partition-healer.ts`.
- **P2 DRY (`9b28d27`, `0f3849c`, `f5ed23f`):** promovidos `isForbiddenKey`, `isPlainObject`, `compareHlcStamps` y exportados `bytesToHex`/`hexToBytes` en Nivel 0; migrados 9 consumidores L1/L2 sin breaking changes.
- **Shift-Left (`a5e9d93`):** añadido `scripts/secret-scan.mjs` (`npm run secret:scan`, `836` archivos | `findings=0`) y actualizado `.github/PULL_REQUEST_TEMPLATE.md` (`[blocking]`/`[suggestion]`/`[nit]`, CLs pequeños, revisión IA).
- **Optimización colas (`67d77ff`, `2a02e3f`):** `splice` único en `core-ai/circuit-breaker.ts` y cursores amortizados `O(1)` en `core-telemetry/otlp-exporter.ts` y `core-net-sync/src/index.ts`.
- **Docs:** actualizados `README.md` y `README.txt` a `v0.4.0` (`101` paquetes SDK).

## 2027-01-02 — Cierre Bloque 1 (Profundización 11/11 paquetes de dominio)
- Completados todos los subsistemas pendientes de las especificaciones:
  - `core-items-economy` (`8ba1836`): `InventoryContainer`, `HealthPool`, `physics.ts`, `MarketPricingEngine`.
  - `core-quests-progression` (`f46b7ab`): curvas XP, `FactionReputationTracker`, `MasteryTracker`, `RewardCoordinator` (OCC).
  - `core-cinematics-camera` (`8b1dee1`): Bezier/Catmull-Rom, `slerpFixedQuat`, árbitro de cortes, marcadores.
  - `core-loot-requirements` (`4bf97af`): afijos, *soft pity*, `evaluateExtendedRequirementAst`.
  - `core-events-achievements` (`d040fd0`): `DynamicEventEngine`, `GlobalEventCoordinator` (OCC), `StreakAchievementTracker`.
  - `core-dialogue-narrative` (`1124137`): `applyVariableMutations`, `SemanticIntentPort`, `SubtreeCallStack`.
  - `core-telemetry-diagnostics` (`0849504`): `DiagnosticSpanTracer`, `detectThresholdAnomaly`, puertos.
  - `core-agent-ai` (`ab054a6`): `computeFlockingVector`, `ChunkedFlowRevisionTracker`.
  - `core-weather-atmosphere` (`cd128c3`): `WeatherFrontSimulator`, `interpolateMicroclimate`.
  - `core-vehicles`: `dynamics.ts` (suspensión, curva de par, anti-vuelco, snapshot/digest).
  - `core-gpu`: `scheduler.ts` (`planRenderPasses` DAG + `blendTemporalDenoise`).

## 2027-01-02 — Bloque 2: Adaptadores L2 de Persistencia de Dominio de Juego (`104` paquetes SDK)
- **Nuevos adaptadores Nivel 2 (`packages/adapters/*`):** SQL parametrizado, aislamiento por `tenant_id`, cero deps externas y `Result<T, E>`:
  - `@lexsank/adapter-items-sql`: tablas `inventory_items` y `economy_ledger` (append-only, `bigint` en texto).
  - `@lexsank/adapter-quests-store`: tabla `player_quests` con OCC (`expectedVersion`) y `safeJsonReviver`.
  - `@lexsank/adapter-weather-store`: tabla `weather_snapshots` versionada por `(tenant_id, zone_id, world_tick)`.
- **Verificación:** `verify-game-persistence.mjs` (**3/3 PASS contra SQLite real en memoria `node:sqlite`**), `Governance Audit: 104 packages checked | violations=0`, `SBOM: 106 componentes`, `secret:scan: 862 files | findings=0`.

## 2027-01-02 — Bloques 3 y 4 + Release `v0.5.0` (`107` paquetes SDK)
- **Bloque 3 (`4041d67`):** `apps/nexus-demo` (`@lexsank/nexus-demo`, `npm run demo:nexus`) integrando las 4 raíces L3 (`nexus-gpu-orchestrator`, `nexus-world-runtime`, `nexus-rpg-runtime`, `nexus-ai-edge-runtime`) y 4 adaptadores L2 (`items-sql`, `quests-store`, `weather-store` sobre SQLite real, `gpu-metal`).
- **Bloque 4 (nuevos módulos L1 `v0.5.0`):**
  - `@lexsank/core-physics-fixed`: `aabbOverlaps`, `sphereOverlaps`, `raycastAabbFp` (punto fijo determinista).
  - `@lexsank/core-crafting`: `CraftingQueue` con validación de recetas, consumo atómico y cola temporal por `ClockProvider`.
  - `@lexsank/core-replay`: `ReplayRecorder` y `verifyReplayChain` (cadena de hashes SHA-256 + `timingSafeEqualHex`).
- **Verificación:** `verify-block4.mjs` (**3/3 PASS**), `Governance Audit: 107 packages checked | violations=0`, `SBOM: 109 componentes`, `secret:scan: 875 files | findings=0`.

## 2027-01-02 — 5.ª raíz L3 (`LexSank Nexus`): `@lexsank/nexus-server-runtime` (`108` paquetes SDK)
- **Nuevo paquete L3 (`packages/level-3/nexus-server-runtime`):** salas autoritativas multijugador con aislamiento por `tenantId`, límite `maxPlayers`, validación de membresía, grabación determinista de inputs en cadena SHA-256 (`ReplayRecorder`) y exportación verificada (`verifyReplayChain`).
- **Verificación:** `verify-nexus-server.mjs` (**PASS**), `Governance Audit: 108 packages checked | violations=0`, `secret:scan: 879 files | findings=0`.
