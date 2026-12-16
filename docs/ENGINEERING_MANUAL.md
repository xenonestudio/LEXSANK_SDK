<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Manual de Ingeniería: Cómo Construir Funciones y Módulos para el SDK

Este manual establece los estándares de codificación, patrones de diseño y contratos obligatorios para crear nuevas **funciones puras**, **módulos agnósticos (`core-*`)** y **componentes multiplataforma (`platform-web` / `platform-android`)** dentro del SDK.

---

## 1. Taxonomía de Código en el SDK

Antes de escribir una sola línea, clasifica qué vas a construir según su capa de responsabilidad. Mezclar responsabilidades entre capas rompe el aislamiento de 120 FPS y la portabilidad entre Web y Android:

| Tipo de Artefacto | Ubicación | Estado Permitido | Dependencias Permitidas | Regla de Oro |
| :--- | :--- | :--- | :--- | :--- |
| **Función Pura / Matemática** | `packages/core-kinematics`, `core-tokens`, `core-a11y` | **Cero estado externo** (100% determinista) | Ninguna (solo tipos primitivos y `Math`) | Misma entrada $\rightarrow$ siempre misma salida; sin efectos secundarios. |
| **Módulo / Motor de Estado** | `packages/core-bus`, `core-a11y` | Estado encapsulado e inmutable (`ReactiveBus`) | Solo `core-tokens` y `core-bus` | Toda mutación ocurre vía eventos tipados y requiere `.dispose()`. |
| **Driver / Adaptador Runtime** | `platform-web/runtime`, `platform-android/runtime` | Referencias mutables aisladas (`useRef`, `Animatable`) | `core-*` + APIs nativas (`rAF`, `StateFlow`) | Prohibido disparar re-renders o recomposiciones en bucles de frame. |
| **Componente Visual** | `platform-web/components`, `platform-android/components` | Proyección pura del estado del bus | `core-*` + `runtime` + tokens generados | Debe implementar `SpatialSurface`, teclado (`core-a11y`) y `reduced-motion`. |

---

## 2. Cómo Construir Funciones Puras (Núcleo Agnóstico)

Las funciones del núcleo (`core-*`) alimentan tanto a Web como a Android. Deben ser **predecibles, libres de asignaciones innecesarias en bucles críticos (zero-GC pressure)** y tipadas de forma estricta.

### 2.1 Reglas de Diseño de Funciones

1. **Inmutabilidad por Defecto (`readonly`)**: Todos los objetos de entrada deben marcarse como `Readonly<T>` o usar propiedades `readonly` para impedir mutaciones accidentales.
2. **Pre-asignación en Rutas Críticas (120 Hz)**: Si una función se ejecuta dentro del `KinematicScheduler` ($120\text{ veces por segundo}$), evita crear objetos o arrays nuevos (`{ ... }`, `.map()`, `.filter()`) dentro del cuerpo de la función; opera sobre primitivos o escribe sobre un objeto *buffer* pre-asignado.
3. **Nomenclatura Semántica**:
   * `compute*`: Cálculos matemáticos o geométricos puros (ej. `computeOpticalSurface`, `computeDeltaE2000`).
   * `resolve*`: Resolución de reglas, tokens o prioridades (ej. `resolveKinematicProfile`).
   * `build*`: Construcción de estructuras de datos declarativas (ej. `buildTabTriggerSemantics`).
   * `step*`: Avance discreto de una simulación física en $\Delta t$ (ej. `stepSpringParticle`).

### 2.2 Plantilla Estándar de una Función Pura

```typescript
// packages/core-kinematics/src/spatial-magnet.ts

export interface MagnetInput {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly targetCenterX: number;
  readonly targetCenterY: number;
  /** Radio máximo de atracción en px/dp */
  readonly radius: number;
  /** Fuerza máxima de desplazamiento (0.0 a 1.0) */
  readonly strength: number;
}

export interface MagnetOffset {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly isActive: boolean;
}

const INACTIVE_OFFSET: MagnetOffset = Object.freeze({
  offsetX: 0,
  offsetY: 0,
  isActive: false,
});

/**
 * Calcula el desplazamiento magnético de un control hacia el puntero
 * usando atenuación suave sin generar basura en memoria cuando está fuera de rango.
 */
export function computeMagneticPull(input: MagnetInput): MagnetOffset {
  const dx = input.pointerX - input.targetCenterX;
  const dy = input.pointerY - input.targetCenterY;
  const distSq = dx * dx + dy * dy;
  const radiusSq = input.radius * input.radius;

  // Salida temprana (Zero-allocation) si el puntero está fuera del radio de influencia
  if (distSq >= radiusSq || input.radius <= 0) {
    return INACTIVE_OFFSET;
  }

  const dist = Math.sqrt(distSq);
  // Factor de atenuación cuadrática inversa suave (1 en el centro -> 0 en el borde)
  const falloff = Math.pow(1 - dist / input.radius, 2) * input.strength;

  return {
    offsetX: dx * falloff,
    offsetY: dy * falloff,
    isActive: true,
  };
}
```

---

## 3. Cómo Construir un Nuevo Módulo en el Monorepo

Cada vez que necesites añadir una capacidad transversal (por ejemplo, `@sdk/core-gestures` para reconocimiento multiplataforma de *swipe*, *pinch* y *long-press*), sigue exactamente esta anatomía de paquete:

### 3.1 Estructura Obligatoria de Directorios

```text
packages/<nombre-modulo>/
├── package.json             # Declaración ESM estricta y peer/workspace dependencies
├── tsconfig.json            # Hereda de ../../tsconfig.base.json con strict: true
└── src/
    ├── index.ts             # ÚNICO punto de entrada público (Barrel file controlado)
    ├── types.ts             # Interfaces públicas, eventos y configuraciones
    ├── <feature>-engine.ts  # Implementación principal desacoplada
    └── __tests__/
        └── <feature>.spec.ts# Pruebas unitarias deterministas y de memoria
```

### 3.2 Contrato de `package.json` para Paquetes `core-*`

```json
{
  "name": "@sdk/core-gestures",
  "version": "1.0.0",
  "type": "module",
  "sideEffects": false,
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "dependencies": {
    "@sdk/core-bus": "workspace:*",
    "@sdk/core-kinematics": "workspace:*"
  },
  "devDependencies": {
    "typescript": "^5.8.0",
    "vitest": "^3.0.0"
  }
}
```

### 3.3 Regla de Encapsulamiento en `index.ts`

* Exporta **únicamente** las interfaces y clases que forman parte del contrato público estable.
* Las funciones auxiliares internas, tablas de búsqueda privadas o buffers mutables **no** se exportan en `index.ts`, permitiendo refactorizar la implementación interna sin romper SemVer ni los reportes de `@microsoft/api-extractor`.

---

## 4. Cómo Construir un Componente Multiplataforma Completo (Paso a Paso)

Para añadir un nuevo componente al catálogo (ejemplo: `SpatialAccordion` o `SpatialTooltip`), sigue este flujo estricto en **4 pasos**:

### Paso 1: Definir la Máquina de Estados y Eventos (Agnóstico)
Define el estado mínimo indispensable y los eventos que pueden transformarlo. Nunca guardes valores derivados (como `isClosed` si ya tienes `status === 'closed'`).

```typescript
// 1. Estado inmutable
export interface AccordionItemState {
  readonly expandedIds: ReadonlyArray<string>;
  readonly focusedId: string | null;
}

// 2. Eventos de dominio
export type AccordionEvent =
  | DomainEvent<'TOGGLE_ITEM', { id: string; allowMultiple: boolean }>
  | DomainEvent<'FOCUS_ITEM', { id: string }>;

// 3. Reducer puro
export function accordionReducer(
  state: Readonly<AccordionItemState>,
  event: AccordionEvent
): AccordionItemState {
  switch (event.type) {
    case 'TOGGLE_ITEM': {
      const exists = state.expandedIds.includes(event.payload.id);
      if (exists) {
        return {
          ...state,
          expandedIds: state.expandedIds.filter((item) => item !== event.payload.id),
        };
      }
      return {
        ...state,
        expandedIds: event.payload.allowMultiple
          ? [...state.expandedIds, event.payload.id]
          : [event.payload.id],
      };
    }
    case 'FOCUS_ITEM':
      return { ...state, focusedId: event.payload.id };
    default:
      return state;
  }
}
```

### Paso 2: Conectar Accesibilidad (`@sdk/core-a11y`)
* Si el componente tiene múltiples disparadores (como las cabeceras de un `Accordion`), conecta `RovingTabindexEngine` con `orientation: 'vertical'`.
* Mapea los atributos semánticos obligatorios:
  * **Web**: `aria-expanded={isExpanded}`, `aria-controls={panelId}`, `role="region"` en el panel.
  * **Android**: `Modifier.semantics { heading(); stateDescription = if (isExpanded) "Expandido" else "Contraído" }`.

### Paso 3: Conectar Cinemática (`@sdk/core-kinematics`)
* **Prohibido animar `height: auto` directamente en CSS** mediante transiciones lineales.
* Mide la altura real del contenido (`scrollHeight` en Web / `LookaheadScope` en Compose) y conduce la apertura con el perfil `fluid` ($k=320, \zeta=0.89$) para evitar rebote excesivo en bloques de texto.
* Aplica `overflow: hidden` / `Modifier.clipToBounds()` durante la transición y libéralo al alcanzar `isAtRest === true` para que los anillos de foco internos o sombras hijas no queden recortados.

### Paso 4: Implementar Proyecciones Visuales en Web y Android
* **Web (`platform-web`)**:
  * Usa `useBusSelector` para que cada ítem del acordeón solo se re-renderice si **su propio** estado `isExpanded` o `isFocused` cambia.
  * Envuelve el contenedor en `<SpatialSurface elevation="raised">` respetando la **Ley de Curvatura Concéntrica** ($R_{\text{ext}} = R_{\text{int}} + \text{padding}$).
* **Android (`platform-android`)**:
  * Usa `bus.collectSlice { it.expandedIds.contains(itemId) }` para aislar las recomposiciones por ítem.
  * Usa `SpatialSurface(elevation = ElevationLevel.Raised)` y `sdkInsetFocusRing`.

---

## 5. Checklist de Revisión Antes de Hacer Commit

Antes de dar por terminada cualquier función, módulo o componente nuevo, verifica estos 7 puntos:

1. **¿Tiene cero dependencias de plataforma si está en `core-*`?** (Ningún `window`, `document`, `React` o `androidx.*`).
2. **¿Las animaciones corren a 120 FPS sin re-renders?** (Mutación directa en `rAF` en Web; lectura diferida en `graphicsLayer`/`drawWithCache` en Android).
3. **¿Los colores usan tokens OKLCH?** (Ningún `#hex` o `rgb()` hardcodeado).
4. **¿Los radios anidados cumplen $R_{\text{ext}} = R_{\text{int}} + P$?**
5. **¿Los números dinámicos usan `tabular-nums` / `"tnum"`?**
6. **¿Se limpia toda suscripción al desmontar?** (`SubscriptionScope.dispose()` / `DisposableEffect`).
7. **¿Respeta `prefers-reduced-motion`?** (Conmutación automática al perfil `instant`).
