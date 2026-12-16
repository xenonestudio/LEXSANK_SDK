<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Contexto Maestro y Reglas de Ingeniería para Antigravity — SDK de Diseño Reactivo y Cinemático (Web & Android)

Este documento define las reglas arquitectónicas, estándares visuales, estructura del monorepo y flujos de verificación obligatorios para todos los agentes autónomos que operen en este espacio de trabajo dentro de **Antigravity**.

---

## 1. Misión del Proyecto y Stack Tecnológico

Construir un **SDK de Diseño Multiplataforma de Grado Industrial** que soporte simultáneamente **Web** y **Android** con paridad perceptual ($\Delta E_{00} < 1.0$) y ejecución sostenida a **120 FPS** ($\le 8.33\text{ ms}$ por fotograma).

* **Núcleo Agnóstico (`packages/core-*`)**: TypeScript estricto (`strict: true`), cero dependencias externas y cero importaciones de APIs del DOM, React o Android.
* **Plataforma Web (`packages/platform-web`)**: React 19, **Tailwind CSS v4.3** (*CSS-first* con `@theme`), primitivas headless (**Base UI / Radix**), y motores de animación (**Motion** / **View Transitions API** / integrador propio).
* **Plataforma Android (`packages/platform-android`)**: **Jetpack Compose 1.13+** (Kotlin), **Compose Unstyled** (capa *renderless* sobre `Compose Foundation`, sin Material 2/3), **LookaheadScope** para FLIP nativo y shaders en **Skia** (`drawWithCache` / `graphicsLayer`).

---

## 2. Reglas Inviolables de Arquitectura (Hard Constraints)

Todo código generado o modificado por un agente debe cumplir estrictamente estas 6 restricciones:

1. **Aislamiento de Dependencias Unidireccional**:
   * `core-tokens` $\rightarrow$ sin dependencias.
   * `core-bus`, `core-kinematics`, `core-a11y` $\rightarrow$ solo pueden importar tipos de `core-tokens` o `core-bus`.
   * `platform-web` y `platform-android` $\rightarrow$ consumen `core-*`, nunca se importan entre sí.
2. **Cero Re-renders / Recomposiciones por Cinemática u Óptica**:
   * **Web**: El movimiento del puntero (`pointermove`), resortes y transiciones FLIP deben mutar directamente `element.style.transform`, `opacity` o variables CSS (`--pointer-x`, `--pointer-y`) dentro de `requestAnimationFrame`. Prohibido usar `useState` para valores de animación continua.
   * **Android**: Las animaciones y gestos táctiles deben leerse exclusivamente en fase de **Layout** (`Modifier.offset { ... }`) o **Draw** (`Modifier.graphicsLayer { ... }`, `Modifier.drawWithCache`). El contador de recomposiciones de nodos hijos debe permanecer en `0`.
3. **Espacio de Color Perceptual OKLCH**:
   * Prohibido usar colores hexadecimales arbitrarios o `hsl()` en la definición de tokens. Toda paleta, estado (`hover`, `pressed`, `disabled`) y transparencia se define en `oklch(L C H / alpha)`.
4. **Ley de Curvatura Concéntrica**:
   * Todo contenedor anidado debe cumplir $R_{\text{externo}} = R_{\text{interno}} + P_{\text{padding}}$.
5. **Cifras Tabulares en Datos Dinámicos**:
   * Todo contador, latencia o métrica numérica debe aplicar `font-variant-numeric: tabular-nums` (Web) y `fontFeatureSettings = "tnum"` (Android).
6. **Higiene Determinista de Memoria y Accesibilidad**:
   * Toda suscripción al `ReactiveBus` debe registrarse en un `SubscriptionScope` y liberarse al desmontar (`dispose()` / `DisposableEffect`).
   * Todo componente interactivo debe implementar `RovingTabindexEngine`, `FocusTrapStack` (en overlays), anillo de foco interno (`InsetFocusRing`) y degradación automática bajo `prefers-reduced-motion` / `ANIMATOR_DURATION_SCALE`.

---

## 3. Topología del Monorepo a Generar

```text
sdk-design-system/
├── GEMINI.md                        # Este archivo de reglas globales para Antigravity
├── package.json                     # Workspaces + scripts de build, test y benchmark
├── packages/
│   ├── core-tokens/                 # [Fase 1] JSON W3C 2025.10 + Compilador AST (CSS @theme & Kotlin)
│   ├── core-bus/                    # [Fase 2] ReactiveBus tipado, FSM, SubscriptionScope y MemoryAuditor
│   ├── core-kinematics/             # [Fase 3] Solucionador analítico de resortes, FLIP y óptica espacial
│   ├── core-a11y/                   # [Fase 4] RovingTabindex, FocusTrapStack LIFO y puente semántico
│   ├── platform-web/                # [Fase 5] Tailwind v4 + SpatialSurface, SpatialTabs, SpatialDialog, FloatingDock
│   └── platform-android/            # [Fase 6] Jetpack Compose 1.13 + Skia SpatialSurface, Lookahead Tabs, BottomSheet
└── tooling/
    ├── benchmarks/                  # [Fase 7] Playwright CDP Tracing (< 2.5ms P95), Vitest --expose-gc, Macrobenchmark
    └── visual-regression/           # [Fase 7] Comparador perceptual CIEDE2000 (Delta-E < 1.0)
```

---

## 4. Sistema Visual y Escala de Elevación ($Z_0 \dots Z_5$)

Al implementar componentes visuales, respeta siempre la jerarquía de planos físicos iluminados cenitalmente:

| Nivel | Token | Altura | Material y Tratamiento Óptico |
| :--- | :--- | :--- | :--- |
| $Z_0$ | `surface.canvas` | $0\text{px} / 0\text{dp}$ | Lienzo base (`oklch(0.135 0.010 260)` oscuro / `oklch(0.965 0.004 255)` claro). |
| $Z_1$ | `surface.sunken` | $-2\text{px} / -2\text{dp}$ | Cavidad para inputs y pistas de tabs (`inset 0 1px 2px` oscuro + micro-reflejo inferior). |
| $Z_2$ | `surface.raised` | $2\text{px} / 2\text{dp}$ | Tarjetas Bento y celdas agrupadas; bisel especular superior `1px` ($L + 0.07$). |
| $Z_3$ | `surface.floating` | $8\text{px} / 8\text{dp}$ | Popovers y `FloatingDock`; cristal translúcido (`blur 16px` + grano estocástico $1.8\%$). |
| $Z_4$ | `surface.overlay` | $16\text{px} / 16\text{dp}$ | Modales y `BottomSheet`; desenfoque denso (`blur 32px`) + doble sombra de oclusión. |
| $Z_5$ | `surface.top` | $24\text{px} / 24\text{dp}$ | `CommandPalette` y `ToastStack`; iluminación reactiva al puntero/tacto. |

### Perfiles Físicos Calibrados (`@sdk/core-kinematics`)
* **`snappy`**: $k = 500, c = 35, m = 1$ ($\zeta = 0.78$) — Botones, toggles, píldora de tabs.
* **`fluid`**: $k = 320, c = 32, m = 1$ ($\zeta = 0.89$) — Menús, acordeones, despliegue de toasts.
* **`spatial`**: $k = 260, c = 32.25, m = 1$ ($\zeta = 1.00$) — Modales, expansión FLIP de tarjetas Bento.
* **`elastic`**: $k = 420, c = 22, m = 1$ ($\zeta = 0.54$) — Micro-vibración de validación y badges.
* **`instant`**: $k = \infty$ — Activado automáticamente cuando `prefers-reduced-motion` está activo.

---

## 5. Plan de Ejecución Autónomo para Agentes (Workflow por Fases)

Cuando se te solicite construir o expandir el proyecto, ejecuta las tareas siguiendo estrictamente este orden de dependencias y verifica cada etapa antes de avanzar:

### Etapa 1: Cimientos y Compilador de Tokens (`packages/core-tokens`)
1. Crear `tokens.resolver.json` con la paleta OKLCH, constantes de resorte, escalas de elevación y densidad (`compact`, `comfortable`, `spacious`).
2. Implementar el compilador en Node/TypeScript que genere `dist/tokens.generated.css` (bloque `@theme` para Tailwind v4) y `dist/GeneratedTokens.kt` (objetos `@Immutable` para Jetpack Compose).
3. **Verificación**: Ejecutar el script de compilación y comprobar que ambos archivos se emiten sin errores de esquema.

### Etapa 2: Núcleos Agnósticos (`core-bus`, `core-kinematics`, `core-a11y`)
1. Implementar `ReactiveBus`, `createFsmReducer`, `SubscriptionScope` y `MemoryAuditor` en `packages/core-bus`.
2. Implementar `stepSpringParticle` (solución analítica cerrada), `KinematicScheduler`, `FlipTransition` (con contra-escala inversa) y `computeOpticalSurface` en `packages/core-kinematics`.
3. Implementar `RovingTabindexEngine`, `FocusTrapStack` (pila LIFO), `SemanticsBridge` y `AccessibilityGovernor` en `packages/core-a11y`.
4. **Verificación**: Ejecutar Vitest (`npm test`) validando 100% de cobertura en transiciones FSM, invarianza física $60\text{Hz}$ vs $120\text{Hz}$, continuidad $C^1$ ante interrupciones y $0$ fugas tras $10,000$ ciclos con `--expose-gc`.

### Etapa 3: Implementación Web (`packages/platform-web`)
1. Configurar Tailwind CSS v4 (`@import "tailwindcss";`) y las utilidades ópticas (`sdk-surface-*`, `sdk-focus-ring`, `sdk-material-grain`).
2. Implementar `useBusSelector` (`useSyncExternalStore`) y `useSpringDriver` (driver imperativo sobre `rAF`).
3. Construir los componentes de producción: `SpatialSurface`, `SpatialButton`, `SpatialTabs` (con FLIP y estiramiento por velocidad), `SpatialDialog`, `FloatingDock`, `SpatialToastStack` y `SpatialSkeleton`.
4. **Verificación**: Ejecutar Playwright comprobando `CLS = 0`, `0` re-renders durante gestos de puntero y conformidad WCAG 2.2 AA con `axe-core`.

### Etapa 4: Implementación Android (`packages/platform-android`)
1. Configurar el módulo Gradle con **Jetpack Compose 1.13+** y **Compose Unstyled**.
2. Implementar `AndroidReactiveBus`, `collectSlice`, `SpatialSurface` (con `Modifier.drawWithCache` en Skia), `SpatialButton`, `SpatialTabs` (`LookaheadScope`), `SpatialModal` y `SpatialBottomSheet` gestual.
3. **Verificación**: Compilar el módulo Kotlin y validar métricas de `AccessibilityChecks` y pruebas de recomposición.

### Etapa 5: Quality Gates y Regresión Perceptual (`tooling/*`)
1. Ejecutar `web-frame-budget.spec.ts` (CDP Tracing $\le 2.5\text{ ms}$ P95) y `computeDeltaE2000` verificando paridad cromática ($\Delta E_{00} < 1.0$) entre Web y Android.

---

## 6. Protocolo de Respuesta y Edición en Antigravity

* **Cambios Atómicos**: Al implementar una fase, genera primero los tipos e interfaces públicas, luego la implementación y finalmente los tests unitarios/visuales correspondientes.
* **No Simplificar Físicas ni Accesibilidad**: Nunca sustituyas el solucionador analítico de resortes por `setTimeout` o transiciones CSS lineales, ni omitas el manejo de teclado (`RovingTabindex` / `FocusTrapStack`) en ningún componente interactivo.
* **Reporte de Artefactos**: Al finalizar cada bloque de tareas, entrega un resumen conciso de los archivos creados y los resultados de las pruebas automatizadas ejecutadas.
