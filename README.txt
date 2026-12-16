LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
Creado: 2026-12-15 | Editado: 2026-12-15

========================================================================
LEXSANK_SDK — SDK de Diseño Reactivo y Cinemático Multiplataforma
========================================================================

1. ALCANCE
----------
SDK de diseño headless-first, cinemático y espacial para Web y Android:
- Nivel 0: `packages/core-tokens` (tokens OKLCH, elevación Z0..Z5, resortes, compilador CSS/Kotlin).
- Nivel 1: `packages/core-bus`, `packages/core-kinematics`, `packages/core-a11y` (agnósticos de plataforma).
- Nivel 2: `packages/platform-web` (Tailwind v4 + Base UI/Radix + Motion) y `packages/platform-android` (Jetpack Compose + Compose Unstyled + Skia).
- Tooling: `tooling/benchmarks` y `tooling/visual-regression`.

Qué hace actualmente (Fases 1 a 8 — Completo):
- Fase 1 (`core-tokens`): Tokens W3C 2025.10 en OKLCH, estados interactivos y compilador CSS/Kotlin (Delta-E 2000 < 1.0).
- Fase 2 (`core-bus`): Bus reactivo (`ReactiveBus`), cola FIFO, FSM (`createFsmReducer`), `SubscriptionScope` y `MemoryAuditor`.
- Fase 3 (`core-kinematics`): Solucionador analítico de resortes, `KinematicScheduler`, FLIP con contra-escala y óptica espacial.
- Fase 4 (`core-a11y`): `RovingTabindexEngine`, `FocusTrapStack` LIFO, puente WAI-ARIA y `AccessibilityGovernor` (`prefers-reduced-motion`).
- Fase 5 (`platform-web`): Implementación React 19 / Tailwind v4 (`SpatialSurface`, `FocusTrapPortal`, `SdkPortalRoot`, `SpatialButton`, `SpatialTabs`, `SpatialDialog`) con 0 re-renders cinemáticos y bundle < 14 KB gzipped.
- Fase 6 (`platform-android`): Implementación nativa Jetpack Compose + Compose Unstyled + Skia (`SpatialSurface`, `sdkInsetFocusRing`, `FocusTrapBox`, `SpatialButton`, `SpatialTabs`, `SpatialModal`, `AndroidReactiveBus`, `LegacyXmlBridge`, `sdk-bom`).
- Fase 7 (`tooling/benchmarks` y `tooling/visual-regression`): Quality Gates automatizados (Zero-Leak V8 `--expose-gc` 10k ciclos, presupuesto 120Hz P95 <= 2.5ms, CDP trace parser, Macrobenchmark Android y regresión perceptual CIEDE2000 < 1.0).
- Fase 8 (Empaquetado, Gobernanza y Adopción): `sideEffects: false`, `registry.json` (`shadcn` CLI), `docs/api-surface.lock.json`, `npm run release:check` y workflow CI `.github/workflows/ci-quality-gates.yml`.

Qué NO hace todavía:
- Ejecución de Gradle Android en este equipo (requiere configurar `ANDROID_HOME` localmente o ejecutar en runner Android CI).
- Publicación activa a NPM / Maven Central (lista para etiquetar `v1.0.0` cuando se definan credenciales de registro).

2. STACK
--------
- Node.js >= 20 (ESM) + TypeScript 5.8 (strict)
- Pruebas nativas con `node:test`
- Salidas multiplataforma: CSS (`@theme`) y Kotlin (`androidx.compose.ui.graphics.*`)

3. USO
------
- Instalar dependencias:
  npm install
- Validar tokens y compilar salidas CSS/Kotlin:
  npm run tokens:build
- Compilar y verificar tipos:
  npm run build
  npm run typecheck
- Ejecutar pruebas unitarias, V8 GC Zero-Leak y CIEDE2000:
  npm test
- Ejecutar Sandbox Web y pruebas reales en Chromium (Playwright + axe-core + CDP):
  npm --workspace=@lexsank/web-sandbox run dev
  npm --workspace=@lexsank/web-sandbox run test:e2e
- Verificar fronteras arquitectónicas y bloqueo SemVer:
  npm run release:check

4. VARIABLES DE ENTORNO
-----------------------
Este paquete de Fase 1 no requiere variables de entorno ni secretos.
