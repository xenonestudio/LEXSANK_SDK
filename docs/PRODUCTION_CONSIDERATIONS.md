<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Consideraciones Críticas de Producción y Desarrollo del SDK

Este documento recoge las decisiones de ingeniería operativa, ergonomía multiplataforma y observabilidad necesarias para llevar el SDK desde la arquitectura teórica hasta un entorno de producción estable en **Web** y **Android**, evitando los cuellos de botella más comunes durante el desarrollo.

---

## 1. Estrategia del "Esqueleto Caminante" (*Walking Skeleton*)

Antes de construir la totalidad del catálogo visual, el primer hito de ingeniería debe validar **toda la tubería de compilación y ejecución de extremo a extremo** utilizando un único componente de prueba (`SpatialSurface` + `SpatialButton`):

1. **Flujo Único de Verdad**: Definir un token OKLCH y una constante de resorte en `packages/core-tokens` $\rightarrow$ compilar automáticamente `tokens.generated.css` y `GeneratedTokens.kt` $\rightarrow$ conectarlos a `core-bus` y `core-kinematics` $\rightarrow$ renderizar el componente en una aplicación anfitriona Web y una aplicación Android reales.
2. **Validación Temprana de Tiempos de Compilación**: Si el ciclo de edición y recarga (*Hot Reload* / *Fast Refresh*) supera los $2\text{ segundos}$ o requiere pasos manuales entre paquetes del monorepo, debe ajustarse la configuración de `Turborepo` / `tsup` / `Gradle` en el día 1 antes de escalar el número de módulos.

---

## 2. Interoperabilidad, Internacionalización (RTL) y Modos de Entrada

Un SDK multiplataforma debe adaptarse dinámicamente al idioma, dirección de lectura y hardware de entrada del dispositivo sin romper sus físicas ni su geometría:

### 2.1 Soporte Bidireccional Estricto (`LTR` / `RTL`)
* **Ejes Lógicos**: Prohibido utilizar propiedades físicas fijas (`margin-left`, `padding-right`, `left: 0`) en layouts o cálculos de desplazamiento. Se deben emplear propiedades lógicas (`margin-inline-start`, `inset-inline-start` en Web; `Arrangement.Start`, `Alignment.CenterStart` en Compose).
* **Inversión de Vectores Cinemáticos y Ópticos**: Tanto `RovingTabindexEngine` (inversión de `ArrowLeft` / `ArrowRight`) como las traslaciones FLIP horizontales y el ángulo de incidencia de luz especular deben invertir automáticamente su eje horizontal cuando el contexto del documento sea `dir="rtl"` o `LayoutDirection.Rtl`.

### 2.2 Composición de Texto (`IME`) y Teclado
* **Protección durante Composición IME**: En campos de búsqueda instantánea (`SpatialInput`, `SpatialCommandPalette`), los filtros reactivos y las animaciones de lista deben pausarse mientras exista una sesión activa de composición de caracteres (`compositionstart` hasta `compositionend`) para no interrumpir la escritura de acentos o alfabetos complejos.

### 2.3 Transición Dinámica entre Puntero Fino y Tacto
* En dispositivos híbridos (laptops táctiles o tablets con trackpad), un usuario puede alternar entre mouse y pantalla táctil en la misma sesión.
* Los controladores ópticos (`interactiveLight`) deben discriminar `PointerEvent.pointerType === 'mouse'` frente a `'touch'`, limpiando inmediatamente cualquier halo radial residual al levantar el dedo (`pointerup` / `pointercancel`) para evitar efectos "pegados" en pantalla.

---

## 3. Higiene de Empaquetado, *Treeshaking* y Compatibilidad SSR

Para que las aplicaciones anfitrionas mantengan tiempos de arranque instantáneos y cero errores de hidratación:

1. **Cero Efectos Secundarios al Importar (`sideEffects: false`)**:
   * Importar cualquier módulo de `@sdk/core-*` o `@sdk/platform-*` **no debe** registrar listeners globales en `window`, iniciar bucles `requestAnimationFrame` ni instanciar singletons con estado mutable.
   * Todo observador global (`KinematicScheduler`, `AccessibilityGovernor`) debe inicializarse de forma perezosa (*lazy initialization*) al montar el primer componente activo y suspenderse al desmontar el último.
2. **Compatibilidad Estricta con SSR / Hydration**:
   * En entornos de renderizado en servidor (Next.js, TanStack Start, Remix), APIs como `window`, `document` y `window.matchMedia` no existen.
   * Todos los hooks de lectura del entorno (`prefers-reduced-motion`, tema claro/oscuro, ancho de viewport) deben devolver un estado inicial determinista en el servidor y sincronizarse con el cliente dentro de `useEffect` / `useLayoutEffect`, garantizando **cero errores de *hydration mismatch***.
3. **Presupuesto de Tamaño Automatizado (`size-limit`)**:
   * Configurar auditorías de peso por punto de entrada en CI para asegurar que importar un control individual (`@sdk/platform-web/button`) no arrastre el código de componentes complejos como `SpatialDataTable` o `SpatialCommandPalette`.

---

## 4. Observabilidad Interna y Herramientas de Depuración (*SDK DevTools*)

Depurar trayectorias FLIP, interrupciones de resorte o fugas de suscripciones a ciegas ralentiza el desarrollo. El SDK debe incluir un proveedor opcional de diagnóstico (`<SdkDevToolsProvider enabled={isDev}>`) que habilite cuatro capacidades en desarrollo:

1. **Control Global de Escala Temporal (`timeScale`)**:
   * Un multiplicador de tiempo inyectable en `KinematicScheduler` (por ejemplo, `timeScale = 0.2`) que ralentiza todas las simulaciones físicas al $20\%$ de su velocidad real sin alterar sus ecuaciones, permitiendo inspeccionar visualmente el estiramiento elástico, la contra-escala FLIP y las interrupciones en cámara lenta.
2. **Superposición de Geometría FLIP y Anillos de Foco**:
   * Modo de inspección visual que dibuja en pantalla los rectángulos *First* (rojo punteado) y *Last* (verde punteado) durante las transiciones compartidas, junto con los márgenes del `InsetFocusRing` y las áreas táctiles mínimas ($44\text{px} / 48\text{dp}$).
3. **Telemetría de Bus y Auditoría de Memoria en Vivo**:
   * Exposición de métricas en tiempo real (`MemoryAuditor.getActiveBusCount()`, eventos despachados por segundo y contador de suscriptores activos) para confirmar visualmente que al navegar entre rutas los recursos regresan a `0`.
4. **Monitor de Presupuesto de Fotograma ($120\text{ Hz}$)**:
   * Indicador ligero en esquina que alerta en consola cuando un fotograma ejecutado por el SDK supera el umbral de $2.5\text{ ms}$ en Web o $4.5\text{ ms}$ en Android.

---

## 5. Documentación Viva (*Dual Sandbox*) y Validación Real

La calidad de un sistema de diseño se degrada si sus componentes no se prueban bajo condiciones extremas antes de publicarse:

* **Entornos de Exhibición Sincronizados**:
  * **Web**: *Ladle* o *Storybook* configurado con barras de herramientas globales para alternar en vivo entre **Modo Oscuro / Claro**, los tres perfiles de densidad (**`compact`**, **`comfortable`**, **`spacious`**), dirección **`LTR` / `RTL`** y simulación de **`prefers-reduced-motion`**.
  * **Android**: Aplicación *Showcase* con **Showkase** / Previews interactivos de Compose verificando distintos tamaños de fuente del sistema (`fontScale = 0.85f` hasta `2.0f`) y densidades de pantalla.
* **Pruebas de Estrés de Contenido y Accesibilidad Real**:
  * Validar cada componente con textos extremadamente largos (desbordamiento y truncamiento), cadenas vacías, listas de $10,000$ elementos virtualizados y navegación completa **sin mouse ni pantalla táctil** (exclusivamente teclado + lector de pantalla NVDA/VoiceOver en Web y TalkBack en Android).
