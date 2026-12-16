<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Manual de Rendimiento Extremo (120 FPS), Optimización, Retrocompatibilidad y Estandarización

Este documento define las políticas de ingeniería de bajo nivel, estrategias de degradación elegante (*graceful degradation*) y normas de estandarización internacional que garantizan que el SDK opere de forma fluida tanto en dispositivos insignia de $120\text{ Hz}$ como en terminales heredados, manteniendo cohesión técnica a largo plazo.

---

## 1. Arquitectura de Rendimiento Extremo (Presupuesto de 120 FPS)

En una pantalla de $120\text{ Hz}$, el presupuesto total por fotograma es de **$8.33\text{ ms}$** (incluyendo cálculo del SDK, layout del navegador/sistema operativo y rasterización GPU). Para garantizar cero caídas de fotogramas (*jank*), todo código del SDK debe respetar cuatro reglas de ejecución:

### 1.1 Aislamiento de Fases del Pipeline de Renderizado

| Fase del Frame | Qué está PERMITIDO hacer | Qué está PROHIBIDO hacer |
| :--- | :--- | :--- |
| **1. Input / Eventos** | Capturar coordenadas `(x, y)` y marcas de tiempo en variables mutables locales. | Leer `getBoundingClientRect()`, mutar el DOM o disparar `setState`. |
| **2. Simulación Física (`rAF`)** | Ejecutar matemática pura (`stepSpringParticle`) y escribir `transform` / `opacity`. | Intercalar lecturas de layout con escrituras de estilo (*Layout Thrashing*). |
| **3. Layout / Medición** | Medir dimensiones una sola vez en `ResizeObserver` o `LookaheadScope`. | Medir geometría dentro de bucles de animación continuos. |
| **4. Draw / Composición GPU** | Operar sobre capas promovidas (`translate3d`, `scale3d`, `graphicsLayer`). | Animar `width`, `height`, `top`, `left`, `margin`, `box-shadow` o `filter: blur()`. |

### 1.2 Eliminación de Presión sobre el Garbage Collector (*Zero-GC Hot Paths*)
* **Buffers Pre-asignados**: En bucles que corren a $120\text{ Hz}$ (`KinematicScheduler`, `computeOpticalSurface`), nunca instancies objetos literales `{ x, y }`, arrays temporales ni *closures* en cada tick. Reutiliza estructuras mutables internas y expón solo vistas de lectura.
* **Desactivación Automática en Reposo (*Idle Sleep*)**: Cuando todas las partículas físicas cumplen `isAtRest === true`, el planificador cancela su suscripción al VSync (`cancelAnimationFrame`), reduciendo el consumo de CPU del SDK exactamente al **$0.0\%$** cuando la interfaz está quieta.

### 1.3 Virtualización y Diferido de Capas Pesadas
* **Listas y Tablas ($> 50$ ítems)**: `SpatialDataTable` y listas largas deben renderizar únicamente los nodos visibles en el viewport más un margen de amortiguación (*overscan* de 3 a 5 filas), reciclando contenedores DOM/Compose.
* **Presupuesto de Desenfoque (`backdrop-blur`)**: Nunca superponer más de **2 superficies translúcidas con blur activo** simultáneamente. Si se abre un `SpatialDialog` ($Z_4$) sobre un `FloatingNavbar` ($Z_3$), el navbar suspende temporalmente su `backdrop-filter` mientras permanece oculto detrás del velo modal.

---

## 2. Optimización de Carga, Memoria y Energía (Batería)

1. **Adaptación Térmica y de Ahorro de Energía**:
   * **Web**: Detectar cambios de visibilidad de pestaña (`document.visibilityState === 'hidden'`) para pausar inmediatamente simulaciones no esenciales y liberar timers.
   * **Android**: Respetar `PowerManager.isPowerSaveMode` reduciendo la frecuencia de muestreo de efectos ópticos ambientales (como el halo radial al puntero) sin afectar la respuesta funcional de los controles.
2. **Carga Perezosa (*Code Splitting* Granular)**:
   * Los componentes complejos (`SpatialDataTable`, `SpatialCommandPalette`) y los shaders ópticos avanzados se importan de forma dinámica (`lazy()`), manteniendo el núcleo crítico inicial por debajo de **$14\text{ KB}$ gzipped**.
3. **Caché de Geometría y Shaders**:
   * **Web**: Uso de `ResizeObserver` centralizado (una sola instancia compartida por toda la aplicación en lugar de un observer por componente) para invalidar cachés de coordenadas FLIP.
   * **Android**: Todo objeto `Brush`, `Path` y `Shader` en Skia se construye exclusivamente dentro de `Modifier.drawWithCache`, recalculándose únicamente cuando cambia el tamaño (`Size`) del contenedor.

---

## 3. Estrategia de Retrocompatibilidad y Degradación Elegante

Un SDK empresarial debe funcionar sin romperse en navegadores con 2-3 años de antigüedad y en versiones anteriores de Android (API 24+ / Android 7.0+), degradando sus efectos ópticos de forma controlada sin perder funcionalidad ni accesibilidad.

### 3.1 Matriz de Fallback Progresivo (*Progressive Enhancement*)

| Capacidad Moderna | Implementación Óptima (Baseline Actual) | Fallback Automático en Entornos Heredados |
| :--- | :--- | :--- |
| **Espacio de Color OKLCH** | `oklch(L C H / alpha)` nativo en CSS y `ColorSpaces.Oklab` en Android. | Compilador `core-tokens` emite declaración previa en `sRGB` / `display-p3` como respaldo automático. |
| **Curvas de Resorte CSS (`linear()`)** | `animation-timing-function: linear(...)` para View Transitions. | Fallback automático a `cubic-bezier(0.22, 1, 0.36, 1)` mediante `@supports`. |
| **Backdrop Blur Translúcido** | `backdrop-filter: blur(24px)` / `Modifier.blur()` (Android 12+). | Superficie sólida de alta opacidad (`alpha = 0.96`) con bisel especular reforzado para mantener contraste AA. |
| **View Transitions API** | `document.startViewTransition()` con elementos compartidos. | Transición FLIP gestionada por `@sdk/core-kinematics` o *cross-fade* seguro de $150\text{ ms}$. |
| **Jetpack Compose Lookahead** | `LookaheadScope` + `SharedTransitionLayout` (Compose 1.13+). | Interpolación estándar con `animateBounds` / `animateContentSize` con el mismo `SpringSpec`. |

### 3.2 Reglas de Retrocompatibilidad de Código y Esquemas
1. **Migración No Destructiva de Tokens**: Si un token semántico es renombrado en una versión `MINOR`, el compilador mantiene un alias con etiqueta `@deprecated` que emite el mismo valor CSS/Kotlin durante al menos un ciclo `MAJOR` completo.
2. **Política de Ventana de Soporte**:
   * **Web**: Últimas 2 versiones principales de Chrome, Edge, Safari (iOS/macOS) y Firefox, cumpliendo el estándar **Baseline Widely Available**.
   * **Android**: `minSdk = 24` (Android 7.0) con `compileSdk = 35+` y soporte completo para dispositivos plegables (*Foldables*) y tablets (`WindowSizeClass`).

---

## 4. Estandarización Técnica y Normativa del Ecosistema

Para que múltiples equipos puedan contribuir al SDK sin fragmentar su arquitectura, todo el monorepo se somete a estándares industriales verificados automáticamente:

### 4.1 Estándares Formales Adoptados
* **Tokens de Diseño**: Especificación oficial **W3C Design Tokens Community Group (DTCG 2025.10)** con extensiones tipadas `$extensions.sdk` para físicas y elevación.
* **Accesibilidad**: Conformidad estricta con **WCAG 2.2 Nivel AA** y patrones autoritativos **WAI-ARIA APG 1.2**.
* **Versionado y Historial de Cambios**: **SemVer 2.0.0** combinado con **Conventional Commits 1.0.0** (`feat:`, `fix:`, `perf:`, `refactor:`, `a11y:`) para generación automatizada de *changelogs* y cálculo de versión mediante *Changesets*.
* **Identificadores y Métricas**: Unidades lógicas estrictas (`rem`/`px` en Web, `dp`/`sp` en Android), tiempos en segundos (`s`) dentro de `core-kinematics` y milisegundos (`ms`) en telemetría.

### 4.2 Gobernanza de Estilo de Código y Calidad Estática
* **TypeScript / Web**: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, formateo determinista con **Biome** (linter + formatter ultrarrápido en Rust).
* **Kotlin / Android**: Reglas oficiales de **ktlint** + **Detekt** con análisis estático del compilador de Compose (`composeCompilerReports`) para detectar clases inestables que provoquen recomposiciones innecesarias.
* **Nomenclatura Universal de Archivos**:
  * Web / TypeScript: `kebab-case.ts` / `kebab-case.tsx` (ej. `spatial-surface.tsx`, `spring-solver.ts`).
  * Android / Kotlin: `PascalCase.kt` (ej. `SpatialSurface.kt`, `AndroidReactiveBus.kt`).
  * Tokens y Documentación: `snake_case` o `kebab-case` consistente sin espacios ni caracteres especiales.

---

## 5. Checklist de Auditoría de Rendimiento y Estándares

Antes de cerrar cualquier ciclo de desarrollo (*sprint* o *release*), el equipo técnico valida los siguientes indicadores:

1. **Cero *Layout Thrashing***: Ninguna lectura geométrica (`offsetWidth`, `getBoundingClientRect`) ocurre después de una mutación de estilo en el mismo fotograma.
2. **Estabilidad de Clases en Compose**: El reporte del compilador de Kotlin confirma que el $100\%$ de los modelos de estado y tokens de UI están marcados como `@Immutable` o `@Stable`.
3. **Degradación Verificada**: Los componentes se han probado con `backdrop-filter` deshabilitado y en dispositivos de gama media, manteniendo legibilidad y contraste $\ge 4.5:1$.
4. **Cumplimiento de Estándares**: `Biome`, `ktlint`, `Detekt` y `Changesets` pasan en CI sin advertencias pendientes.
