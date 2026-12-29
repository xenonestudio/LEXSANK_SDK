<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-16 -->

# STRUCTURE — LEXSANK_SDK

## Scope
Multiplatform reactive, kinematic, and spatial Design SDK (Web & Android). Strict unidirectional dependency topology: Level 0 (`core-tokens`) -> Level 1 (`core-bus`, `core-kinematics`, `core-a11y`) -> Level 2 (`platform-web`, `platform-android`).

## Directory Topology
- `GEMINI.md` — Project-level Antigravity engineering rules & hard constraints.
- `.agents/skills/` — Workspace skills (`sdk-new-component`, `sdk-perf-audit`, `sdk-release-audit`).
- `docs/ENGINEERING_MANUAL.md` — Standards for pure functions, modules, and multiplatform components.
- `docs/PRODUCTION_CONSIDERATIONS.md` — Walking skeleton, RTL/IME, hybrid mouse/touch, SSR, and SDK DevTools guide.
- `docs/API_AND_SECURITY_MANUAL.md` — Public API design, progressive disclosure, CSP/XSS defense, payload redaction, supply chain security.
- `docs/PERFORMANCE_AND_STANDARDS_MANUAL.md` — 120 FPS zero-GC hot paths, battery/thermal adaptation, progressive enhancement, and standards.
- `docs/specs/` — Archived specification documents (`01-arquitectura.md` through `08-fase-8-empaquetado-gobernanza.md`, `ui-kit-01` through `ui-kit-05`) + `docs/api-surface.lock.json` (SemVer public export lock).
- `.github/workflows/ci-quality-gates.yml` — Automated CI/CD quality gates (`web-and-core-gates`, `web-browser-e2e` with Playwright + axe-core + CDP, and `android-quality-gates` with JDK 17 + Gradle 8.13 `testDebugUnitTest`).
- `apps/web-sandbox/` — **[Done]** Interactive Vite + React 19 Web Sandbox (`src/App.tsx`) + real Chromium E2E gates (`e2e/sdk-browser-gates.spec.ts`: Tailwind v4 OKLCH, `axe-core` WCAG 2.2 AA, CLS=0, 0 re-renders, CDP P95 <= 2.5ms).
- `packages/core-tokens/` — **[Phase 1 — Done]** W3C Design Tokens 2025.10, OKLCH math, algorithmic state derivation, spatial surfaces ($Z_0 \dots Z_5$), spring physics, and CSS/Kotlin AST compiler.
  - `schema/tokens.schema.json` — Strict JSON Schema (Draft 2020-12).
  - `primitives/colors.tokens.json`, `primitives/physics.tokens.json` — OKLCH brand/semantic colors, spring specs, radii, fluid typography.
  - `semantic/surfaces.tokens.json` — 6 spatial elevation levels + directional light vector.
  - `tokens.resolver.json` — Master resolver manifest.
  - `src/types.ts` — Core TypeScript contracts (`OklchColor`, `TokenAST`, `CompiledSpatialSurface`, `CompiledSpringToken`, `ValidationResult`).
  - `src/color-math.ts` — `oklchToOklab`, `oklabToOklch`, `oklabToCieLab`, `deltaE2000`, `deriveInteractiveStates`, `computeDampingRatio`, `formatOklchCss`.
  - `src/validator.ts` — `validateTokenDocument`, `scanForbiddenKeys`, strict bounds checks.
  - `src/compiler/build-ast.ts` — `buildTokenAST`, `loadResolverConfig`.
  - `src/compiler/emit-css.ts` — `emitWebCss` (Tailwind v4 `@theme` + `[data-theme="light"]`).
  - `src/compiler/emit-kotlin.ts` — `emitAndroidKotlin` (`SdkDesignTokens`, `SpatialSurfaceToken`, `ColorSpaces.Oklab`, `SpringSpec`).
  - `src/compiler/cli.ts` — Atomic file emitter (`--validate-only` or full compile).
  - `tests/core-tokens.test.ts` — 5 automated checks including $\Delta E_{00} < 1.0$ cross-platform parity.
- `packages/core-bus/` — **[Phase 2 — Done]** Platform-agnostic typed reactive bus, deterministic FSM, lifecycle `SubscriptionScope`, and `MemoryAuditor` (`WeakRef`/`FinalizationRegistry`).
  - `src/types.ts` — `DomainEvent`, `AnyDomainEvent`, `EventMeta`, `KinematicProfile`, `Selector`, `EqualityFn`, `StateListener`, `EventMiddleware`, `shallowEqual`.
  - `src/reactive-bus.ts` — `ReactiveBus` (FIFO re-entrant dispatch queue, selector slice isolation, `devMode` `Object.freeze`, `dispose()`).
  - `src/fsm-machine.ts` — `createFsmReducer`, `TransitionTable`, `FsmState`.
  - `src/subscription-scope.ts` — `SubscriptionScope` (LIFO resource disposal, `bindAbortSignal`).
  - `src/memory-auditor.ts` — `MemoryAuditor` (`registerBus`, `markDisposed`, `getActiveBusCount`, `getDetectedLeakCount`).
  - `src/privacy.ts` — `redactSensitivePayload` (recursive sensitive-field redaction + anti-proto-pollution).
  - `src/__tests__/` — `reactive-bus.spec.ts`, `fsm-machine.spec.ts`, `memory-leaks.stress.ts` (10,000 cycles / 250,000 subscriptions).
- `packages/core-kinematics/` — **[Phase 3 — Done]** Platform-agnostic closed-form spring solver, auto-sleeping 120Hz scheduler, FLIP engine with inverse child counter-scale, and spatial optics.
  - `src/types.ts` — `SpringPresetName`, `SpringConfig`, `KinematicParticle`, `Rect2D`, `FlipTransform`, `Vector2D`, `Vector3D`, `OpticalSurfaceOutput`.
  - `src/spring-solver.ts` — `SPRING_PRESETS`, `createSpringParticle`, `stepSpringParticle` (analytical underdamped/critical/overdamped + `instant`), `retargetParticle`.
  - `src/kinematic-scheduler.ts` — `KinematicScheduler` (rAF/VSync injected loop with auto-sleep at rest).
  - `src/flip-coordinator.ts` — `FlipTransition` (4-phase FLIP inversion + `inverseScaleX/Y` + corner-radius compensation).
  - `src/optical-engine.ts` — `GLOBAL_LIGHT_SOURCE`, `computeOpticalSurface` (Gaussian pointer falloff + Z-axis ambient occlusion).
  - `src/spatial-magnet.ts` — `computeMagneticPull` (zero-allocation inactive singleton, inverse-quadratic pull).
  - `src/performance-governor.ts` — `PerformanceGovernor` (zero-GC `Float64Array` sliding-window P95 + cooldown hysteresis for `high|balanced|low`).
  - `src/__tests__/` — `spring-solver.spec.ts`, `flip-coordinator.spec.ts`, `optical-engine.spec.ts`, `spatial-magnet.spec.ts`, `performance-governor.spec.ts`.
- `packages/core-a11y/` — **[Phase 4 — Done]** Platform-agnostic accessibility contracts (`RovingTabindexEngine`, `FocusTrapStack`, `SemanticsBridge`, `AccessibilityGovernor`).
  - `src/types.ts` — `Orientation`, `ActivationMode`, `FocusableItemDescriptor`, `RovingFocusConfig`, `SemanticAriaSnapshot`.
  - `src/roving-tabindex.ts` — `RovingTabindexEngine` (directional navigation, RTL, loop, 650ms typeahead, disabled skipping).
  - `src/focus-trap-stack.ts` — `FocusTrapStack` (LIFO modal focus containment, Tab/Shift+Tab wrap, Escape, focus restoration).
  - `src/semantics-bridge.ts` — `buildTabTriggerSemantics`, `buildOverlayTriggerSemantics`.
  - `src/motion-preferences.ts` — `AccessibilityGovernor` (reduced-motion downgrade to `'instant'`).
  - `src/__tests__/` — `roving-tabindex.spec.ts`, `focus-trap-stack.spec.ts`, `semantics-bridge.spec.ts`.
- `packages/platform-web/` — **[Phase 5 — Done]** React 19 / Web implementation with zero re-render kinematics, Tailwind v4 CSS-first tokens, and WAI-ARIA.
  - `styles/base.css`, `styles/materials.css`, `styles/layout-typography.css`, `styles/focus-ring.css` — Tailwind v4 `@layer`, frosted glass (`Z0..Z5`), 128px SVG grain, Bento grid, density profiles, dual typography (`Plus Jakarta Sans` + `JetBrains Mono` `tabular-nums`), inset focus ring.
  - `src/runtime/` — `use-bus-selector.ts`, `use-subscription-scope.ts`, `use-spring-value.ts` (`setWebTimeScale`), `use-controllable-state.ts`, `safe-theme.ts` (`applySafeOklchToken`), `a11y-provider.tsx`, `density-provider.tsx`, `devtools-provider.tsx`.
  - `src/primitives/` — `spatial-surface.tsx` (rAF pointer CSS vars + grain), `focus-trap-portal.tsx` (LIFO portal), `portal-root.tsx` (`SdkPortalRoot`).
  - `src/components/` — `button/spatial-button.tsx`, `input/spatial-input.tsx`, `switch/spatial-switch.tsx`, `checkbox/spatial-checkbox.tsx`, `slider/spatial-slider.tsx`, `badge/spatial-badge.tsx`, `tabs/` (`spatial-tabs.tsx`, `tabs-state.ts`, `tabs-list.tsx`, `tabs-trigger.tsx`), `dialog/spatial-dialog.tsx`, `layout/bento-grid.tsx`, `navigation/floating-dock.tsx`, `navigation/floating-navbar.tsx`, `command/spatial-command-palette.tsx`, `feedback/spatial-toast-stack.tsx`, `feedback/spatial-skeleton.tsx`, `data/spatial-data-table.tsx`.
  - `src/__tests__/` — `spatial-tabs.spec.tsx`, `spatial-dialog.spec.tsx`, `controls.spec.tsx`, `navigation.spec.tsx`, `data-feedback.spec.tsx`, `security.spec.tsx`, `spring-driver.spec.tsx`, `render-budget.spec.tsx`.
- `packages/platform-android/` — **[Phase 6 — Done]** Jetpack Compose + Compose Unstyled + Skia native library (`compileSdk 36`, `minSdk 26`, 48dp touch targets).
  - `build.gradle.kts`, `settings.gradle.kts` — Android library & Compose Compiler metrics config.
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/tokens/GeneratedTokens.kt` — Synced from `@lexsank/core-tokens` (`SdkDesignTokens`).
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/runtime/` — `ReactiveBus.kt`, `LifecycleScope.kt`, `A11yEnvironment.kt`.
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/spatial/` — `SpatialSurface.kt` (Skia `drawWithCache` + `graphicsLayer`), `MaterialShaders.kt` (`sdkSpecularBevel`), `InsetFocusRing.kt`.
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/primitives/FocusTrapBox.kt` — LIFO keyboard/D-Pad focus containment.
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/layout/BentoGrid.kt` — `BentoSpan`, `BentoRow`, `BentoCell`.
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/typography/DensityAndTypography.kt` — `DensityMode`, `SdkDensityMetrics` (concentric `outerCardRadius`), `LocalSdkDensity`, `SdkTypography` (`tnum`).
  - `src/commonMain/kotlin/com/lexsank/sdk/designsystem/components/` — `button/SpatialButton.kt`, `controls/SpatialControls.kt`, `tabs/SpatialTabs.kt`, `sheet/SpatialModal.kt`, `navigation/SpatialBottomSheet.kt`, `navigation/FloatingDock.kt`, `feedback/SpatialFeedback.kt` (`SpatialSkeleton`, `SpatialEmptyState`).
  - `src/androidUnitTest/kotlin/com/lexsank/sdk/designsystem/` — `SpatialTabsFlipTest.kt`, `RecompositionBudgetTest.kt`.
- `tooling/benchmarks/` — **[Phase 7 — Done]** CI Quality Gates: `web-frame-budget.ts` (CDP `FireAnimationFrame` parser + P95), `memory-leak-gate.spec.ts` (10k cycles + V8 `--expose-gc` + `WeakRef`), `kinematics-invariance.spec.ts` (1,000-particle 120Hz P95 `< 2.5ms`), `android-macrobenchmark/SpatialKinematicsBenchmark.kt`.
- `tooling/visual-regression/` — **[Phase 7 — Done]** Exact CIEDE2000 (`delta-e-2000.ts`), `baselines/surfaces-z0-z5.baseline.json`, and `cross-platform-diff.spec.ts` ($\Delta E_{00} < 1.0$).
- `tooling/release-check/` — **[Phase 8 — Done]** `verify-release.mjs` (core-* isolation scan, `sideEffects: false`, Web `registry.json` + subpaths, Android BOM/XML bridge, SemVer `api-surface.lock.json` verification).
- `packages/level-0/` — **[v0.2.0 Core — 6 pkgs, 0 ext deps]** `core-canonical`, `core-time`, `core-kernel` (`SECURITY_LEVEL`, `SecurityLabel`), `core-crypto` (PQC/Custody ports, `zeroizeBytes`, `hashBounded`, `encryptAesGcm`/`decryptAesGcm`, `deriveHkdfSha256`), `core-patterns`, `core-resilience`.
- `packages/level-1/` — **[v0.2.0 Domains — 35 pkgs]** `core-auth` (CARTA + optional `HardwareAuthService` Passkey/TPM/YubiKey), `core-rbac` (ABAC + O(1) bitmask `MlsPolicyEngine`), `core-profile`, `core-currency`, `core-relations`, `core-address`, `core-telemetry`, `core-notifications`, `core-layout`, `core-identity-media`, `core-face-mapping`, `core-transport` (18B mux + opt-in `TrafficShaper`), `core-p2p` (HLC + `DdilOutboxQueue` + `BftQuorumEngine`), `core-audit` (HMAC + Ed25519 + ML-DSA-65 anti-downgrade), `core-sync`, `core-security`, `core-memory`, `core-intelligence`, `core-ai`, `core-resilience-runtime` (`CircuitBreakerEngine`, `FlowController`, `BackpressureController`, `RetryOrchestrator`, `RateLimiter`, `ResiliencePipeline`), `core-observability` (`W3CContextPropagator`, `CausalTracer`, `CausalMetricsEngine`, `ObservabilityEventRouter`), `core-scheduler` (`DeterministicScheduler`, `DeterministicJobQueue`, `InMemoryJobStore`, `planNextRetry`), `core-config` (`loadConfig`, `mergeConfigLayers`, `resolveEnvironment`, `redactConfig`, `validateAndCoerceConfig`), `core-worker` (`WorkerSupervisor`, `WorkerLifecycleMachine`, `WorkerRuntimeAdapter`), `core-schema` (`validateSchema`, `serializeContract`, `deserializeContract`, `SchemaRegistry`, `checkSchemaCompatibility`), `core-access` (`RealTimePolicyEngine`, `AccessDecisionCache`, `assertTenantIsolation`, `evaluateAllConditions`, `emitAccessAudit`), `core-transformation` (`createPipeline`, `mapSchema`, `normalizeValue`, `safeClone`, `deepFreeze`, `allOfRules`/`anyOfRules`), `core-coordination` (`InMemoryLockProvider`, `TermLeaderElector`, `LightweightConsensus`, `validateFencingToken`), `core-graph` (`DirectedGraph`, `DEFAULT_GRAPH_BOUNDS`, `topologicalSort`, `traceLineage`, `serialize`), `core-policy` (`compilePolicy`, `evaluatePolicy`, `validateExprSafety`, `DEFAULT_POLICY_SANDBOX`), `core-eval` (`parseExpression`, `evaluateExpression`, `evaluateAst`, `DEFAULT_EVAL_BOUNDS`), `core-store` (`InMemoryCoreStore`, `DEFAULT_STORE_BOUNDS`, OCC, WAL, Outbox, secondary indexes), `core-stream` (`createChunkStream`, `mapStream`, `filterStream`, `batchStream`, `takeStream`, `StreamMulticast`), `core-hardware` (`selectOptimalAccelerator`, `PeripheralRegistry`, `evaluateHardwareGovernance`, `DEFAULT_HARDWARE_BOUNDS`), `core-opt` (`DEFAULT_MCU_PROFILES`, `FixedBufferPool`, `computeHeapFragmentationPct`, `evaluateDegradationPlan`).
- `packages/adapters/` — **[v0.2.0 Adapters — 6 pkgs]** `persistence`, `sockets-web`, `sockets-node`, `app-shell`, `pqc-node` (Node 24 `ML-KEM-768`/`ML-DSA-65` + cached SPKI verifier), `custody-adaptive` (TEE HTTPS/nonce client + Rust `napi-rs` `zeroize`/`mlock` crate + automatic Node fallback).
- `tooling/formal/` — `bft_mls_invariants.tla` + `verify-invariants.mjs` (exhaustive finite-state MLS & BFT verifier).
- `tooling/fuzz/` — `run-fuzz.mjs` (seeded deterministic fuzzer, 4 targets) + `rust_fuzz_target.rs`.
- `tooling/supply-chain/` — `generate-sbom.mjs` (reproducible CycloneDX 1.5 SBOM with full `dist/*.js` SHA-256).
- `.github/workflows/ci-slsa.yml` — Hermetic CI (`npm ci --ignore-scripts`), `verify:all`, `npm audit`, SBOM artifact & OIDC SLSA provenance (`actions/attest-build-provenance@v2`).
- `scripts/` — `audit-governance.mjs` (47 pkgs) + `scripts/tests/` (`verify-v020`, `stress-chaos-security-v020`, `verify-persistence`, `verify-p2p-transport`, `verify-transport-extensions`, `verify-telemetry-audit`, `verify-pqc`, `verify-custody-adaptive`, `verify-mls-hw-auth`, `verify-tactical-resilience`, `verify-nexus-v020`, `verify-resilience-runtime`, `verify-observability`, `verify-sync-contracts`, `verify-ai-runtime`, `verify-scheduler`, `verify-config`, `verify-worker`, `verify-schema`, `verify-access`, `verify-transformation`, `verify-coordination`, `verify-graph`, `verify-policy`, `verify-crypto-extensions`, `verify-eval`, `verify-store`, `verify-stream`, `verify-hardware`, `verify-opt`, `load-dynamic-military-grade`, benchmarks/soak/break-it).
