# Guía Arquitectónica Exhaustiva: SDK de Diseño Reactivo y Cinemático Multiplataforma (Web & Android)

---

# PARTE 1: Fundamentos Arquitectónicos, Topología y Gobernanza del Sistema

## 1.1 Tesis de Ingeniería y Antipatrones a Erradicar

La construcción de un SDK de diseño de grado industrial exige abandonar los modelos tradicionales donde los componentes visuales contienen estado mutable, estilos acoplados y animaciones basadas en duraciones rígidas. Este SDK se erige sobre cuatro axiomas inmutables:

1. **Separación Radical entre Lógica, Estado y Renderizado (Headless-First)**: Un componente es una máquina de estados finitos (FSM) determinista acoplada a un bus reactivo. La capa visual (DOM en Web, árbol de nodos Skia en Android) es únicamente una proyección pura del estado actual y de las coordenadas calculadas por el motor cinemático.
2. **Cinemática No Bloqueante (Decoupled Physics)**: La actualización del estado lógico ocurre en $0\text{ ms}$ (síncrona) para garantizar la integridad de los datos y la respuesta inmediata de tecnologías asistivas. Las transiciones visuales se delegan a un solucionador de ecuaciones diferenciales de segundo orden que opera de forma asíncrona sobre propiedades compuestas por GPU (`transform`, `opacity`, `graphicsLayer`), evitando el *layout thrashing* y asegurando interrumpibilidad en cualquier instante $t$.
3. **Renderizado Espacial Basado en Óptica y Geometría**: Se prohíbe el uso de sombras paralelas estáticas arbitrarias. La jerarquía visual se modela mediante un espacio tridimensional continuo ($Z_0 \dots Z_5$), un vector de iluminación direccional $\vec{L}$, oclusión ambiental calculada por proximidad y materiales translúcidos físicos (`Mica`, `Acrylic`, desenfoque progresivo).
4. **Determinismo de Memoria y Accesibilidad Estructural**: Ningún componente puede dejar suscripciones activas tras abandonar el árbol de renderizado. Asimismo, la semántica de accesibilidad (`WAI-ARIA` en Web, `SemanticsNode` en Android) no es opcional ni configurable externamente de forma insegura: forma parte del contrato interno de la máquina de estados.

## 1.2 Topología del Monorepo y Fronteras de Dependencia

El sistema se organiza como un monorepo estricto donde las dependencias fluyen unidireccionalmente desde el núcleo agnóstico hacia las implementaciones de plataforma. Queda estrictamente prohibido que `core-*` importe cualquier API del DOM, React, Kotlin/Android UI o librerías de terceros.

```text
sdk-design-system/
├── packages/
│   ├── core-tokens/                 # [Nivel 0] Fuente única de verdad (W3C Design Tokens 2025.10)
│   │   ├── schema/                  # Validadores JSON Schema estrictos para tokens
│   │   ├── primitives/              # Escalas OKLCH, constantes de resorte, radios, tipografía fluida
│   │   ├── semantic/                # Mapas contextuales (elevación, oclusión, luz, estados)
│   │   └── compiler/                # Motor Style Dictionary + AST generators (CSS @theme & Kotlin)
│   │
│   ├── core-bus/                    # [Nivel 1] Bus reactivo tipado, señales y gestión de ciclo de vida
│   │   ├── signals/                 # Primitivas reactivas sin fugas de memoria (WeakRef / Cleanup)
│   │   ├── event-bus/               # Despachador de eventos inmutables y middleware de telemetría
│   │   └── fsm/                     # Motor de máquinas de estado finitas para componentes complejos
│   │
│   ├── core-kinematics/             # [Nivel 1] Motor de físicas y geometría FLIP agnóstico
│   │   ├── integrators/             # Solucionadores RK4 y semi-implícitos de Euler para resortes
│   │   ├── flip-engine/             # Cálculo de matrices de inversión geométrica (First-Last-Invert-Play)
│   │   └── optical-math/            # Cálculo de vectores de luz, ángulos especulares y oclusión
│   │
│   ├── core-a11y/                   # [Nivel 1] Contratos de accesibilidad y navegación por teclado
│   │   ├── focus-manager/           # Roving Tabindex, Focus Trap y pila de restauración de foco
│   │   └── aria-bridge/             # Mapeo abstracto de roles, estados y propiedades semánticas
│   │
│   ├── platform-web/                # [Nivel 2] Implementación Web (Tailwind CSS v4 + Base UI/Radix + Motion)
│   │   ├── runtime-adapter/         # Puente entre core-bus y React (useSyncExternalStore) / Vanilla
│   │   ├── spatial-shaders/         # Directivas de iluminación por puntero (rAF) y capas CSS
│   │   ├── primitives/              # Wrappers headless con contratos WAI-ARIA estrictos
│   │   └── components/              # Catálogo final de componentes estilizados con tokens OKLCH
│   │
│   └── platform-android/            # [Nivel 2] Implementación Android (Jetpack Compose + Compose Unstyled)
│       ├── runtime-adapter/         # Puente entre core-bus y Compose SnapshotState / StateFlow
│       ├── spatial-modifiers/       # Modifiers Skia (drawWithCache) para luz, oclusión y blur
│       ├── primitives/              # Primitivas renderless sobre Compose Foundation
│       └── components/              # Catálogo final desacoplado mediante Compose Styles API
│
└── tooling/
    ├── benchmarks/                  # Pruebas de frame-time (< 8.3ms a 120Hz) y detección de leaks
    └── visual-regression/           # Comparación perceptual Delta-E (OKLCH) entre Web y Android
```

---

# PARTE 2: Sistema de Tokens Perceptuales, Espaciales y Compilación (`core-tokens`)

## 2.1 Espacio de Color Perceptual OKLCH y Matemáticas de Estado

Los espacios sRGB o HSL presentan distorsiones perceptuales graves: un azul y un amarillo con el mismo valor `L=50%` en HSL tienen luminancias radicalmente distintas para el ojo humano. El SDK adopta exclusivamente **OKLCH** ($\text{oklch}(L, C, H)$):

* **$L$ (Luminosidad perceptual)**: Rango $[0, 1]$ (o $0\%$ a $100\%$). Garantiza que dos colores con el mismo $L$ tengan exactamente el mismo contraste perceptual frente a un fondo dado.
* **$C$ (Croma / Saturación)**: Rango $[0, 0.4]$. Controla la pureza del color, con recortes automáticos (*gamut mapping*) hacia sRGB o Display-P3 según las capacidades de la pantalla.
* **$H$ (Matiz / Hue)**: Ángulo en grados $[0^\circ, 360^\circ]$.

### Derivación Algorítmica de Estados Interactivos
En lugar de definir manualmente 15 tonos por cada color de marca o superficie, el compilador calcula los estados interactivos aplicando transformaciones matemáticas deterministas sobre el token base $\text{Base} = (L_0, C_0, H_0)$:

* **Estado Reposo (`idle`)**: $(L_0, C_0, H_0)$
* **Estado Hover (`hover`)**: $(L_0 + \Delta L_{\text{dir}} \cdot 0.04, C_0 \cdot 1.05, H_0)$
* **Estado Presionado (`pressed`)**: $(L_0 - \Delta L_{\text{dir}} \cdot 0.03, C_0 \cdot 0.95, H_0)$
* **Estado Foco (`focus-ring`)**: $(0.72, 0.16, H_{\text{accent}})$ con contraste mínimo garantizado $\Delta L \ge 0.45$ respecto a la superficie subyacente.
* **Estado Deshabilitado (`disabled`)**: $(L_0, C_0 \cdot 0.25, H_0)$ con opacidad estructural $\alpha = 0.55$.

*(Donde $\Delta L_{\text{dir}} = +1$ en modo oscuro y $-1$ en modo claro, asegurando que la interacción siempre incremente el contraste visual hacia el usuario).*

## 2.2 Sistema de Elevación Espacial, Oclusión e Iluminación

El SDK modela la interfaz como un conjunto de láminas físicas suspendidas en un eje $Z$ bajo una fuente de luz cenital-frontal ubicada en $\vec{L} = (0, -1, 1)$.

| Token de Superficie | Elevación ($Z$) | Desenfoque de Fondo (*Backdrop Blur*) | Oclusión Ambiental (*Ambient Occlusion*) | Borde Especular (*Specular Highlight*) |
| :--- | :--- | :--- | :--- | :--- |
| **`surface.canvas`** | $0\text{px} / 0\text{dp}$ | $0\text{px}$ | $\alpha = 0.00$ | Ninguno |
| **`surface.sunken`** | $-2\text{px} / -2\text{dp}$ | $0\text{px}$ | Sombra interna superior $1\text{px}$ ($\alpha = 0.08$) | Borde inferior $1\text{px}$ ($L + 0.04$) |
| **`surface.raised`** | $2\text{px} / 2\text{dp}$ | $0\text{px}$ | Difusión corta $4\text{px}$ ($\alpha = 0.05$) | Borde superior $1\text{px}$ ($L + 0.07$) |
| **`surface.floating`** | $8\text{px} / 8\text{dp}$ | $16\text{px}$ | Difusión media $12\text{px}$ ($\alpha = 0.12$) | Gradiente perimetral superior ($L + 0.12$) |
| **`surface.overlay`** | $16\text{px} / 16\text{dp}$ | $32\text{px}$ | Difusión profunda $24\text{px}$ ($\alpha = 0.22$) | Borde completo $1\text{px}$ ($L + 0.15$) |
| **`surface.top`** | $24\text{px} / 24\text{dp}$ | $48\text{px}$ | Difusión máxima $36\text{px}$ ($\alpha = 0.30$) | Dinámico reactivo al cursor/tacto |

## 2.3 Especificación del Compilador de Tokens (Style Dictionary Pipeline)

El archivo maestro `tokens.resolver.json` sigue la especificación **W3C Design Tokens 2025.10** y alimenta un transformador AST personalizado que emite dos artefactos sincronizados en tiempo de compilación:

1. **Salida Web (`tokens.generated.css`)**:
   ```css
   @theme {
     /* Colores Perceptuales OKLCH */
     --color-surface-canvas: oklch(0.14 0.01 260);
     --color-surface-raised: oklch(0.18 0.012 260);
     --color-surface-floating: oklch(0.22 0.015 260 / 0.82);

     /* Constantes Físicas para el Motor Cinemático */
     --spring-snappy-stiffness: 500;
     --spring-snappy-damping: 32;
     --spring-snappy-mass: 1;

     /* Óptica y Profundidad */
     --blur-surface-floating: 16px;
     --specular-border-raised: inset 0 1px 0 0 oklch(1 0 0 / 0.08);
     --occlusion-shadow-floating: 0 8px 24px -4px oklch(0 0 0 / 0.35), 0 2px 6px -1px oklch(0 0 0 / 0.20);
   }
   ```

2. **Salida Android (`DesignTokens.kt`)**:
   ```kotlin
   @Immutable
   data class SpatialSurfaceToken(
       val elevation: Dp,
       val backgroundColor: Color,
       val backdropBlurRadius: Dp,
       val specularHighlightColor: Color,
       val ambientOcclusionAlpha: Float
   )

   object SdkDesignTokens {
       val SurfaceFloating = SpatialSurfaceToken(
           elevation = 8.dp,
           backgroundColor = Color(0.22f, 0.015f, 260f, 0.82f, ColorSpaces.Oklab),
           backdropBlurRadius = 16.dp,
           specularHighlightColor = Color.White.copy(alpha = 0.12f),
           ambientOcclusionAlpha = 0.22f
       )
       val SpringSnappy = SpringSpec<Float>(dampingRatio = 0.715f, stiffness = 500f)
   }
   ```

---

# PARTE 3: Arquitectura Reactiva, Bus de Eventos y Máquinas de Estado (`core-bus`)

## 3.1 Contrato del Bus Reactivo Tipado (`ReactiveBus`)

Cada componente compuesto instancia su propio `ReactiveBus` aislado. Ningún subcomponente tiene referencias directas a sus hermanos; toda coordinación ocurre mediante la emisión de eventos inmutables y la suscripción selectiva a porciones del estado (*selectors*).

```typescript
export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  readonly type: TType;
  readonly sourceId: string;
  readonly timestamp: number;
  readonly payload: TPayload;
  readonly meta?: {
    readonly isUserInitiated: boolean;
    readonly kinematicProfile?: 'snappy' | 'fluid' | 'spatial' | 'elastic';
  };
}

export type Unsubscribe = () => void;

export interface ReactiveBus<TState, TEvent extends DomainEvent> {
  /** Devuelve una instantánea inmutable del estado actual en O(1) */
  getSnapshot(): Readonly<TState>;

  /** Despacha un evento hacia el reducer/FSM puro, notificando solo si el estado cambia */
  dispatch(event: TEvent): void;

  /** Suscripción granular con selector y comparador de igualdad para evitar re-renders */
  select<TSlice>(
    selector: (state: Readonly<TState>) => TSlice,
    listener: (slice: TSlice, prevSlice: TSlice) => void,
    equalityFn?: (a: TSlice, b: TSlice) => boolean
  ): Unsubscribe;

  /** Destruye el bus, vacía todos los sets de listeners y congela el estado */
  dispose(): void;
}
```

## 3.2 Integración con Máquinas de Estado Finitas (FSM)

Para eliminar estados imposibles (como un modal que está simultáneamente `opening` y `closing`, o un menú desplegable que recibe foco mientras está `disabled`), cada componente define su transición mediante una función pura de transición $\delta: (S, E) \rightarrow (S', \text{Effects})$:

```typescript
// Ejemplo de estados y transiciones deterministas para un componente Overlay (Dialog / Sheet)
type OverlayStatus = 'closed' | 'opening' | 'open' | 'closing';

interface OverlayState {
  readonly status: OverlayStatus;
  readonly triggerId: string | null;
  readonly activeLayerZ: number;
  readonly pointerOrigin: { x: number; y: number } | null;
}

type OverlayEvent =
  | DomainEvent<'OPEN_REQUESTED', { triggerId: string; origin?: { x: number; y: number } }>
  | DomainEvent<'OPEN_ANIMATION_COMPLETED'>
  | DomainEvent<'CLOSE_REQUESTED', { reason: 'escape' | 'backdrop' | 'programmatic' }>
  | DomainEvent<'CLOSE_ANIMATION_COMPLETED'>;
```

## 3.3 Protocolo Estricto de Ciclo de Vida y Prevención de Fugas de Memoria

En aplicaciones SPA de larga duración o actividades Android con navegación profunda, las fugas de memoria por suscripciones huérfanas son críticas. El SDK impone tres reglas obligatorias:

1. **Propiedad de Suscripción (*Ownership*)**: Toda llamada a `bus.select(...)` debe registrarse en un `SubscriptionScope`.
2. **Desmontaje Determinista**:
   * **En Web**: El adaptador utiliza `useSyncExternalStore` de React 18/19 (que gestiona automáticamente el montaje/desmontaje en modo concurrente) o un `AbortSignal` vinculado al `disconnectedCallback` en Web Components.
   * **En Android**: La recolección del `StateFlow` del bus se ejecuta exclusivamente dentro de `DisposableEffect(bus)` o `collectAsStateWithLifecycle()`, garantizando que al salir del `Lifecycle.State.STARTED` o abandonar la composición se libere la referencia inmediatamente.
3. **Telemetría en Desarrollo**: En modo `DEBUG`, cada `ReactiveBus` mantiene un contador activo de suscriptores. Si un nodo se desmonta y el contador no decrementa en el mismo ciclo de recolección, el SDK emite una advertencia arquitectónica con el *stack trace* de origen.

---

# PARTE 4: Motor Cinemático, Físicas de Resorte y Transiciones FLIP (`core-kinematics`)

## 4.1 Ecuación Diferencial del Movimiento y Solucionador Numérico

El motor cinemático reemplaza las interpolaciones temporales (`cubic-bezier`) por una simulación física continua gobernada por la segunda ley de Newton para un oscilador armónico amortiguado:

$$
m \frac{d^2x}{dt^2} + c \frac{dx}{dt} + k(x - x_{\text{target}}) = 0
$$

Donde:
* $x(t)$ es la posición, escala o ángulo actual en el instante $t$.
* $v(t) = \frac{dx}{dt}$ es la velocidad instantánea (conservada cuando el usuario interrumpe una animación en curso).
* $k$ es la constante de rigidez (*stiffness*).
* $c$ es el coeficiente de amortiguamiento (*damping*).
* $m$ es la masa virtual del elemento (*mass*).

### Conservación de Momento ante Interrupciones
Si un usuario abre un panel (`status: 'opening'`) y a los $80\text{ ms}$ presiona `Escape` (`status: 'closing'`), el motor **no reinicia** la animación desde velocidad cero. Mantiene $x(t)$ y $v(t)$ actuales y simplemente actualiza $x_{\text{target}} = x_{\text{closed}}$, logrando una inversión de trayectoria físicamente natural sin saltos visuales.

## 4.2 Algoritmo FLIP Multiplataforma (*First, Last, Invert, Play*)

Para transiciones de layout compartido (como la píldora activa de unas `Tabs`, el morphing de un botón hacia un diálogo, o el reordenamiento de una lista), el SDK implementa un pipeline FLIP de 4 fases:

1. **Fase 1 — FIRST (Captura Pre-Mutación)**:
   Antes de que el `ReactiveBus` aplique el cambio de estado al árbol visual, el coordinador FLIP registra los rectángulos delimitadores globales ($R_0 = \{x_0, y_0, w_0, h_0\}$) y los radios de borde ($r_0$) de todos los elementos marcados con un `sharedLayoutId`.
2. **Fase 2 — LAST (Medición Post-Mutación)**:
   Se aplica el cambio de estado lógico. El motor de layout (DOM en Web / `LookaheadScope` en Compose) calcula las nuevas coordenadas finales ($R_1 = \{x_1, y_1, w_1, h_1\}$) antes de pintar el frame en pantalla.
3. **Fase 3 — INVERT (Cálculo de Matriz Inversa)**:
   Se calculan los desplazamientos y factores de escala relativos:
   $$\Delta x = x_0 - x_1, \quad \Delta y = y_0 - y_1, \quad S_x = \frac{w_0}{w_1}, \quad S_y = \frac{h_0}{h_1}$$
   Se aplica inmediatamente una transformación matricial inversa sobre la capa de GPU del elemento para que visualmente permanezca en $R_0$. Para evitar distorsión en el contenido interno (texto o iconos) durante el escalado no uniforme, se aplica una **transformación de contra-escala inversa** ($S_x^{-1}, S_y^{-1}$) a los nodos hijos.
4. **Fase 4 — PLAY (Integración Física)**:
   El integrador de resorte conduce $(\Delta x, \Delta y) \rightarrow (0, 0)$ y $(S_x, S_y) \rightarrow (1, 1)$ frame a frame a $120\text{ Hz}$ (`dt = 8.33ms`), liberando la transformación al alcanzar el umbral de reposo ($\epsilon < 0.01\text{px}$).

## 4.3 Óptica Reactiva: Iluminación por Puntero y Oclusión Dinámica

El módulo `optical-math` calcula en tiempo real la interacción entre la posición del cursor/dedo $\vec{P} = (p_x, p_y)$ y el centro geométrico de cada superficie $\vec{C} = (c_x, c_y)$:

* **Vector de Incidencia**: $\vec{D} = \vec{P} - \vec{C}$, con distancia euclidiana $d = \|\vec{D}\|$.
* **Intensidad Especular**: Decae según una función gaussiana $I(d) = I_{\max} \cdot \exp\left(-\frac{d^2}{2\sigma^2}\right)$, iluminando únicamente los bordes cercanos al punto de atención del usuario sin sobrecargar visualmente toda la pantalla.

---

# PARTE 5: Contratos de Accesibilidad, Foco y Ergonomía (`core-a11y`)

## 5.1 Jerarquía de Foco y Roving Tabindex

Todo componente contenedor de múltiples ítems interactivos (`Tabs`, `RadioGroup`, `Menu`, `Select`, `Toolbar`) implementa el patrón **Roving Tabindex**:

* Solo un ítem activo dentro del contenedor posee `tabIndex = 0` (en Web) o `focusable(true)` en el orden primario (en Android). Todos los hermanos reciben `tabIndex = -1`.
* El contenedor escucha las teclas direccionales (`ArrowRight`, `ArrowLeft`, `ArrowUp`, `ArrowDown`, `Home`, `End`) y emite eventos `FOCUS_MOVED` al `ReactiveBus`.
* **Separación entre Foco y Selección**: Configurable por contrato (`activationMode: 'automatic' | 'manual'`). En modo `manual` (recomendado para menús complejos), las flechas mueven el anillo de foco (`focusedId`), mientras que `Enter` o `Space` confirman la selección (`selectedId`).

## 5.2 Contención y Restauración de Foco (*Focus Trap & Stack*)

El `FocusManager` global mantiene una pila LIFO (*Last-In, First-Out*) de contextos modales:

1. Al abrir un componente con capa `surface.overlay` o `surface.top`, el `FocusManager` guarda una referencia al nodo que poseía el foco (`previousActiveElement`) y bloquea la navegación fuera del subárbol del overlay.
2. Si el usuario intenta tabular más allá del último elemento enfocable del modal, el foco cicla deterministamente al primero (y viceversa con `Shift + Tab`).
3. Al cerrarse el overlay, el foco se devuelve de forma síncrona a `previousActiveElement` (o a un elemento de respaldo si el disparador original fue desmontado del árbol).

## 5.3 Anillos de Foco Internos (*Inset Focus Ring*) y Reducción de Movimiento

* **Geometría del Anillo**: Los contornos exteriores (`outline-offset > 0`) suelen ser recortados por contenedores con `overflow: hidden` o `clipToBounds()`. El SDK renderiza el indicador de foco como un trazo interno (`inset`) de $2\text{px}$ con un anillo de separación de $1\text{px}$ del color de la superficie, garantizando visibilidad del 100% en cualquier jerarquía.
* **Adaptación a `prefers-reduced-motion`**: El motor consulta el estado de accesibilidad del sistema operativo (`window.matchMedia('(prefers-reduced-motion: reduce)')` en Web; `Settings.Global.ANIMATOR_DURATION_SCALE` en Android). Si está activo, el rigidez del resorte se fija en $k = \infty$ (transición instantánea de posición) y se aplica una interpolación de opacidad pura de $100\text{ ms}$.

---

# PARTE 6: Implementación de Referencia en Web (`platform-web`)

## 6.1 Stack Tecnológico y Estrategia de Renderizado

* **Estilos y Tokens**: **Tailwind CSS v4.3** configurado en modo *CSS-first* mediante `@theme`, consumiendo directamente el archivo `tokens.generated.css` sin archivos de configuración JS heredados.
* **Primitivas Headless**: Integración sobre **Base UI** (`@base-ui/react`) y **Radix Primitives** (`radix-ui`), utilizando composición polimórfica (`render` prop / `asChild`) para evitar wrappers `<div>` innecesarios en el DOM.
* **Cinemática**: **Motion** (`motion/react`) con `<LazyMotion features={domMax}>` para reducir el bundle inicial, `<LayoutGroup>` para sincronización FLIP y **View Transitions API** nativa para transiciones entre rutas.

## 6.2 Implementación del Componente Base `<SpatialSurface>` (Web)

Este componente materializa el sistema de elevación, oclusión e iluminación reactiva al puntero sin provocar re-renders en React:

```tsx
import React, { useRef, useEffect } from 'react';
import { cn } from '../utils/cn';

export type ElevationLevel = 'canvas' | 'sunken' | 'raised' | 'floating' | 'overlay' | 'top';

export interface SpatialSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  elevation?: ElevationLevel;
  interactiveLight?: boolean;
  children: React.ReactNode;
}

const ELEVATION_CLASSES: Record<ElevationLevel, string> = {
  canvas: 'bg-surface-canvas',
  sunken: 'bg-surface-sunken shadow-inner-sunken border-b border-white/[0.04]',
  raised: 'bg-surface-raised shadow-occlusion-raised border-t border-white/[0.08]',
  floating: 'bg-surface-floating backdrop-blur-md shadow-occlusion-floating border border-white/[0.10]',
  overlay: 'bg-surface-overlay backdrop-blur-xl shadow-occlusion-overlay border border-white/[0.14]',
  top: 'bg-surface-top backdrop-blur-2xl shadow-occlusion-top border border-white/[0.18]',
};

export const SpatialSurface = React.forwardRef<HTMLDivElement, SpatialSurfaceProps>(
  ({ elevation = 'raised', interactiveLight = false, className, children, ...props }, ref) => {
    const internalRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      if (!interactiveLight) return;
      const node = internalRef.current;
      if (!node) return;

      let rafId: number | null = null;
      const handlePointerMove = (e: PointerEvent) => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          const rect = node.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          node.style.setProperty('--pointer-x', `${x}px`);
          node.style.setProperty('--pointer-y', `${y}px`);
          rafId = null;
        });
      };

      node.addEventListener('pointermove', handlePointerMove, { passive: true });
      return () => {
        node.removeEventListener('pointermove', handlePointerMove);
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }, [interactiveLight]);

    return (
      <div
        ref={(el) => {
          internalRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        data-elevation={elevation}
        className={cn(
          'relative overflow-hidden rounded-xl transition-colors duration-150',
          ELEVATION_CLASSES[elevation],
          interactiveLight &&
            'before:pointer-events-none before:absolute before:inset-0 before:opacity-0 hover:before:opacity-100 before:transition-opacity before:duration-300 before:bg-[radial-gradient(280px_circle_at_var(--pointer-x)_var(--pointer-y),oklch(1_0_0/0.09),transparent_80%)]',
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SpatialSurface.displayName = 'SpatialSurface';
```

---

# PARTE 7: Implementación de Referencia en Android (`platform-android`)

## 7.1 Stack Tecnológico y Arquitectura Compose

* **SDK Base**: **Jetpack Compose 1.13+** aprovechando **LookaheadScope** para animaciones de layout FLIP nativas, **Progressive Blur** en el pipeline de renderizado y la **Styles API** para desacoplar la definición visual de la estructura semántica.
* **Primitivas Headless**: **Compose Unstyled** (`com.composables:composeunstyled`) sobre `Compose Foundation`, garantizando que los componentes no arrastren las opiniones rígidas de Material Design y puedan compartir exactamente la misma identidad visual y cinemática que la versión Web.
* **Reactividad**: Conexión directa entre el bus de eventos en Kotlin (`StateFlow` + `SharedFlow`) y el sistema de snapshots de Compose mediante `collectAsStateWithLifecycle()`.

## 7.2 Implementación del Modificador Espacial en Skia (`Modifier.spatialSurface`)

Para alcanzar 120 FPS sin crear capas de composición redundantes, la oclusión ambiental y el borde especular se dibujan directamente en la fase de *Draw* mediante `Modifier.drawWithCache`:

```kotlin
package com.sdk.designsystem.android.spatial

import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

data class SpatialElevationSpec(
    val elevation: Dp,
    val surfaceColor: Color,
    val specularTopColor: Color,
    val specularBottomColor: Color,
    val ambientShadowAlpha: Float,
    val cornerRadius: Dp = 12.dp
)

fun Modifier.spatialSurface(
    spec: SpatialElevationSpec,
    pointerPosition: Offset? = null,
    shape: Shape = RoundedCornerShape(spec.cornerRadius)
): Modifier = composed {
    this
        .graphicsLayer {
            this.shadowElevation = spec.elevation.toPx()
            this.shape = shape
            this.clip = true
            this.ambientShadowColor = Color.Black.copy(alpha = spec.ambientShadowAlpha)
            this.spotShadowColor = Color.Black.copy(alpha = spec.ambientShadowAlpha * 1.2f)
        }
        .background(color = spec.surfaceColor, shape = shape)
        .drawWithCache {
            val strokeWidthPx = 1.dp.toPx()
            val radiusPx = spec.cornerRadius.toPx()

            // Gradiente vertical que simula luz cenital sobre el bisel superior
            val directionalBorderBrush = Brush.verticalGradient(
                colors = listOf(spec.specularTopColor, spec.specularBottomColor),
                startY = 0f,
                endY = size.height
            )

            // Gradiente radial reactivo al punto de contacto táctil
            val touchHighlightBrush = pointerPosition?.let { pos ->
                Brush.radialGradient(
                    colors = listOf(Color.White.copy(alpha = 0.14f), Color.Transparent),
                    center = pos,
                    radius = size.maxDimension * 0.6f
                )
            }

            onDrawWithContent {
                drawContent()

                // Capa de iluminación táctil reactiva
                touchHighlightBrush?.let { brush ->
                    drawRoundRect(
                        brush = brush,
                        cornerRadius = CornerRadius(radiusPx, radiusPx)
                    )
                }

                // Borde especular interno (Inset Specular Highlight)
                drawRoundRect(
                    brush = directionalBorderBrush,
                    size = size,
                    cornerRadius = CornerRadius(radiusPx, radiusPx),
                    style = Stroke(width = strokeWidthPx)
                )
            }
        }
}
```

---

# PARTE 8: Plan de Ejecución, Benchmarking de Rendimiento y Validación

## 8.1 Hoja de Ruta Incremental por Entregables

| Fase | Paquete / Módulo | Entregables Técnicos | Criterio de Aceptación (Definition of Done) |
| :--- | :--- | :--- | :--- |
| **Fase 1** | `core-tokens` | Esquema JSON OKLCH, constantes de resorte y compilador AST a CSS/Kotlin. | 100% de tokens compilados sin errores; diferencia perceptual $\Delta E_{00} < 1.0$ entre Web y Android. |
| **Fase 2** | `core-bus` | `ReactiveBus`, FSM base, `SubscriptionScope` y suite de pruebas de memoria. | 0 fugas de memoria tras 10,000 ciclos de montaje/desmontaje en tests automatizados. |
| **Fase 3** | `core-kinematics` | Solucionador numérico de resortes, motor FLIP y cálculos ópticos. | Interrupción de trayectoria en curso sin discontinuidad de velocidad ($v(t)$ continua). |
| **Fase 4** | `core-a11y` | `FocusManager`, Roving Tabindex, Focus Trap y adaptador `reduced-motion`. | Cumplimiento 100% de criterios WCAG 2.2 AA en navegación exclusiva por teclado. |
| **Fase 5** | `platform-web` | `<SpatialSurface>`, `Button`, `Tabs` (FLIP), `Dialog` y `CommandMenu`. | Bundle core $< 14\text{ KB}$ gzipped; 0 layout shifts (CLS = 0). |
| **Fase 6** | `platform-android` | `Modifier.spatialSurface`, `SpatialButton`, `SpatialTabs` y `SpatialSheet`. | Ejecución sostenida a 120 FPS (frame time $< 8.33\text{ ms}$) en perfiles Macrobenchmark. |

## 8.2 Protocolo de Auditoría de Rendimiento (120 FPS Budget)

Para garantizar fluidez cinematográfica en dispositivos móviles y monitores de alta tasa de refresco, cada componente debe superar tres pruebas automáticas antes de ser fusionado a la rama principal:

1. **Presupuesto de Tiempo por Fotograma (*Frame Budget*)**:
   * A $120\text{ Hz}$, el presupuesto total por frame es de $8.33\text{ ms}$. El SDK reserva un máximo de **$2.5\text{ ms}$** para la ejecución de físicas, actualización del bus y dibujo de capas espaciales, dejando el margen restante para la lógica de negocio de la aplicación anfitriona.
2. **Prohibición de Re-renders / Recomposiciones Cascada**:
   * **Web**: Mediante React DevTools Profiler, el movimiento del puntero sobre una `<SpatialSurface>` debe producir **0 renders** de componentes React (solo mutación de variables CSS vía `rAF`).
   * **Android**: Mediante el Layout Inspector y `Compose Compiler Metrics`, las animaciones de posición o elevación deben ejecutarse exclusivamente en fase de *Draw* o *Layer* (`graphicsLayer`), manteniendo el contador de recomposiciones en `0`.
3. **Auditoría de Memoria y Suscripciones**:
   * Ejecución de pruebas de estrés con `WeakRef` / `FinalizationRegistry` (Web) y `LeakCanary` (Android) verificando que, al destruir un árbol de componentes complejos, el 100% de las instancias de `ReactiveBus` y listeners son recolectadas por el Garbage Collector.