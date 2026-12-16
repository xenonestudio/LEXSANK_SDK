# Fase 5: Implementación de Producción en Web (`@sdk/platform-web`)

## 1. Propósito y Fronteras Arquitectónicas

El paquete `@sdk/platform-web` materializa los núcleos agnósticos (`core-tokens`, `core-bus`, `core-kinematics`, `core-a11y`) en una librería de componentes React 19 / Web de alto rendimiento, diseñada bajo cuatro principios estrictos:

1. **Cero Re-renders por Cinemática u Óptica**: El seguimiento del puntero (`pointermove`), las simulaciones de resorte y las transiciones FLIP mutan directamente propiedades compuestas por GPU (`transform`, `opacity`) y variables CSS personalizadas (`--pointer-x`, `--pointer-y`) mediante `requestAnimationFrame`. React solo renderiza cuando cambia el estado lógico discreto en el `ReactiveBus`.
2. **Estilos *CSS-First* con Tailwind CSS v4**: Se elimina cualquier runtime CSS-in-JS. Los tokens OKLCH, radios, elevaciones y constantes de resorte se consumen directamente desde `@theme` generado por `@sdk/core-tokens`.
3. **Composición Polimórfica Sin Nodos Extra**: Todos los componentes exponen composición limpia mediante `render` prop / `asChild` y atributos `data-*` semánticos (`data-state`, `data-elevation`, `data-focus-visible`), permitiendo personalizar el elemento DOM subyacente sin romper los contratos WAI-ARIA.
4. **Bundle Modular y Tree-Shakeable**: Cada componente se exporta como un punto de entrada independiente (`@sdk/platform-web/tabs`, `@sdk/platform-web/dialog`) con un presupuesto estricto de $< 14\text{ KB}$ gzipped para el núcleo completo.

## 2. Estructura Interna del Paquete `@sdk/platform-web`

```text
packages/platform-web/
├── package.json
├── tsconfig.json
├── styles/
│   ├── base.css                     # Importación de Tailwind v4 + tokens.generated.css + utilidades ópticas
│   └── focus-ring.css               # Definición del anillo de foco interno (.sdk-focus-ring)
└── src/
    ├── index.ts                     # Exportaciones públicas del SDK Web
    ├── runtime/
    │   ├── use-bus-selector.ts      # Puente concurrent-safe hacia @sdk/core-bus (useSyncExternalStore)
    │   ├── use-subscription-scope.ts# Gestión automática de SubscriptionScope al desmontar
    │   ├── use-spring-value.ts      # Hook imperativo que conecta KinematicScheduler con refs DOM
    │   └── a11y-provider.tsx        # Observador global de prefers-reduced-motion y teclado vs puntero
    ├── primitives/
    │   ├── spatial-surface.tsx      # Superficie física con elevación Z, oclusión e iluminación reactiva
    │   └── focus-trap-portal.tsx    # Portal con aislamiento LIFO conectado a FocusTrapStack
    ├── components/
    │   ├── button/
    │   │   └── spatial-button.tsx   # Botón con respuesta táctil de resorte y brillo especular
    │   ├── tabs/
    │   │   └── spatial-tabs.tsx     # Sistema de pestañas con Roving Tabindex y píldora FLIP
    │   └── dialog/
    │       └── spatial-dialog.tsx   # Modal FSM interrumpible con origen espacial y FocusTrap
    └── __tests__/
        ├── spatial-tabs.spec.tsx    # Pruebas de teclado, ARIA y medición FLIP
        ├── spatial-dialog.spec.tsx  # Pruebas de interrupción en vuelo y restauración de foco
        └── render-budget.spec.tsx   # Auditoría automatizada de 0 re-renders bajo movimiento de puntero
```

## 3. Capa de Estilos Base y Óptica CSS (`styles/base.css`)

Tailwind CSS v4 permite declarar utilidades ópticas y tokens espaciales directamente en CSS nativo sin sobrecarga de JavaScript:

```css
@import "tailwindcss";
@import "@sdk/core-tokens/dist/tokens.generated.css";

@layer utilities {
  /* Anillo de foco interno inmunizado contra overflow: hidden */
  .sdk-focus-ring[data-focus-visible="true"] {
    box-shadow:
      inset 0 0 0 1px var(--color-surface-canvas),
      inset 0 0 0 3px var(--color-focus-ring);
  }

  /* Borde especular cenital para superficies elevadas */
  .sdk-specular-raised {
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.09),
      0 2px 6px -1px oklch(0 0 0 / 0.22);
  }

  .sdk-specular-floating {
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.14),
      0 12px 32px -4px oklch(0 0 0 / 0.38),
      0 4px 10px -2px oklch(0 0 0 / 0.24);
  }

  .sdk-specular-overlay {
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.18),
      0 24px 48px -8px oklch(0 0 0 / 0.52),
      0 8px 20px -4px oklch(0 0 0 / 0.30);
  }
}
```

## 4. Runtime Adapter: Conexión Cinemática sin Re-renders (`runtime/use-spring-value.ts`)

Este hook conecta una partícula física de `@sdk/core-kinematics` directamente a un elemento DOM mediante un `callback` imperativo que se ejecuta dentro del `KinematicScheduler` a $120\text{ Hz}$, evitando pasar por el reconciliador de React.

```tsx
import { useEffect, useRef, useCallback } from 'react';
import {
  KinematicParticle,
  KinematicScheduler,
  SPRING_PRESETS,
  SpringConfig,
  stepSpringParticle,
} from '@sdk/core-kinematics';
import { useAccessibilityGovernor } from './a11y-provider';

// Instancia singleton compartida para sincronizar todas las animaciones en un único rAF
const webScheduler = new KinematicScheduler(
  (cb) => window.requestAnimationFrame(cb),
  (id) => window.cancelAnimationFrame(id)
);

export function useSpringDriver(
  initialValue: number,
  config: SpringConfig = SPRING_PRESETS.snappy,
  onFrame: (value: number, velocity: number) => void
) {
  const governor = useAccessibilityGovernor();
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const particleRef = useRef<KinematicParticle>({
    position: initialValue,
    velocity: 0,
    target: initialValue,
    config,
    isAtRest: true,
  });

  useEffect(() => {
    const unregister = webScheduler.register((_ts, dtSeconds) => {
      const p = particleRef.current;
      if (p.isAtRest) return false;

      // Si el usuario tiene prefers-reduced-motion, forzamos salto instantáneo
      const effectiveConfig = governor.getEnvironment().prefersReducedMotion
        ? SPRING_PRESETS.instant
        : p.config;

      stepSpringParticle({ ...p, config: effectiveConfig }, dtSeconds);
      // Actualizamos estado mutable de la partícula
      const tempParticle: KinematicParticle = {
        position: p.position,
        velocity: p.velocity,
        target: p.target,
        config: effectiveConfig,
        isAtRest: p.isAtRest,
      };
      stepSpringParticle(tempParticle, dtSeconds);
      p.position = tempParticle.position;
      p.velocity = tempParticle.velocity;
      p.isAtRest = tempParticle.isAtRest;

      onFrameRef.current(p.position, p.velocity);
      return !p.isAtRest;
    });

    return unregister;
  }, [governor]);

  const setTarget = useCallback((nextTarget: number, nextConfig?: SpringConfig) => {
    const p = particleRef.current;
    if (nextConfig) {
      (p as { config: SpringConfig }).config = nextConfig;
    }
    p.target = nextTarget;
    p.isAtRest = false;
    webScheduler.wake();
  }, []);

  return { setTarget, getCurrentValue: () => particleRef.current.position };
}
```

## 5. Componente Compuesto 1: `<SpatialTabs>` con FLIP y Roving Tabindex

Este componente demuestra la integración completa de las 4 capas anteriores:
1. **`@sdk/core-bus`**: Coordina `selectedId` y `focusedId` de forma desacoplada entre `Tabs.List`, `Tabs.Trigger` y `Tabs.Panel`.
2. **`@sdk/core-a11y`**: Ejecuta `RovingTabindexEngine` para navegación con flechas, `Home`/`End` y emite atributos `role="tab"`, `aria-selected`, `aria-controls`.
3. **`@sdk/core-kinematics`**: Ejecuta `FlipTransition` sobre la píldora indicadora activa (`activeIndicatorRef`) cada vez que cambia `selectedId`, aplicando contra-escala inversa si la píldora contiene elementos internos.

```tsx
import React, { createContext, useContext, useMemo, useRef, useEffect, useCallback } from 'react';
import { ReactiveBus, DomainEvent, SubscriptionScope } from '@sdk/core-bus';
import { RovingTabindexEngine, buildTabTriggerSemantics, FocusableItemDescriptor } from '@sdk/core-a11y';
import { FlipTransition, Rect2D, SPRING_PRESETS, KinematicScheduler } from '@sdk/core-kinematics';
import { useBusSelector } from '../runtime/use-bus-selector';
import { cn } from '../utils/cn';

interface TabsState {
  readonly selectedId: string;
  readonly focusedId: string;
  readonly items: ReadonlyArray<FocusableItemDescriptor>;
}

type TabsEvent =
  | DomainEvent<'REGISTER_TAB', FocusableItemDescriptor>
  | DomainEvent<'UNREGISTER_TAB', { id: string }>
  | DomainEvent<'SELECT_TAB', { id: string }>
  | DomainEvent<'FOCUS_TAB', { id: string }>;

function tabsReducer(state: Readonly<TabsState>, event: TabsEvent): TabsState {
  switch (event.type) {
    case 'REGISTER_TAB': {
      if (state.items.some((i) => i.id === event.payload.id)) return state;
      return { ...state, items: [...state.items, event.payload] };
    }
    case 'UNREGISTER_TAB': {
      return { ...state, items: state.items.filter((i) => i.id !== event.payload.id) };
    }
    case 'SELECT_TAB': {
      return { ...state, selectedId: event.payload.id, focusedId: event.payload.id };
    }
    case 'FOCUS_TAB': {
      return { ...state, focusedId: event.payload.id };
    }
    default:
      return state;
  }
}

interface TabsContextValue {
  readonly bus: ReactiveBus<TabsState, TabsEvent>;
  readonly rovingEngine: RovingTabindexEngine;
  readonly triggerRefs: React.MutableRefObject<Map<string, HTMLButtonElement>>;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export interface SpatialTabsProps {
  defaultValue: string;
  activationMode?: 'automatic' | 'manual';
  orientation?: 'horizontal' | 'vertical';
  children: React.ReactNode;
  className?: string;
}

export function SpatialTabs({
  defaultValue,
  activationMode = 'automatic',
  orientation = 'horizontal',
  children,
  className,
}: SpatialTabsProps) {
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());

  const bus = useMemo(
    () =>
      new ReactiveBus<TabsState, TabsEvent>({
        name: 'SpatialTabs',
        initialState: { selectedId: defaultValue, focusedId: defaultValue, items: [] },
        reducer: tabsReducer,
        devMode: process.env.NODE_ENV !== 'production',
      }),
    [defaultValue]
  );

  const rovingEngine = useMemo(
    () =>
      new RovingTabindexEngine({
        orientation,
        activationMode,
        loop: true,
        enableTypeahead: false,
      }),
    [orientation, activationMode]
  );

  useEffect(() => () => bus.dispose(), [bus]);

  const ctx = useMemo(() => ({ bus, rovingEngine, triggerRefs }), [bus, rovingEngine]);

  return (
    <TabsContext.Provider value={ctx}>
      <div className={cn('flex flex-col gap-3', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export function SpatialTabsList({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ctx = useContext(TabsContext)!;
  const listRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const prevRectRef = useRef<Rect2D | null>(null);

  const selectedId = useBusSelector(ctx.bus, (s) => s.selectedId);

  const measureTriggerRelative = useCallback((id: string): Rect2D | null => {
    const listEl = listRef.current;
    const triggerEl = ctx.triggerRefs.current.get(id);
    if (!listEl || !triggerEl) return null;

    const listBox = listEl.getBoundingClientRect();
    const trigBox = triggerEl.getBoundingClientRect();
    return {
      x: trigBox.left - listBox.left,
      y: trigBox.top - listBox.top,
      width: trigBox.width,
      height: trigBox.height,
      borderRadius: 8,
    };
  }, [ctx]);

  // Ejecución del ciclo FLIP cuando cambia la pestaña seleccionada
  useEffect(() => {
    const indicator = indicatorRef.current;
    const nextRect = measureTriggerRelative(selectedId);
    if (!indicator || !nextRect) return;

    // Posicionamos el layout base en el destino (LAST)
    indicator.style.width = `${nextRect.width}px`;
    indicator.style.height = `${nextRect.height}px`;
    indicator.style.left = `${nextRect.x}px`;
    indicator.style.top = `${nextRect.y}px`;

    const firstRect = prevRectRef.current;
    prevRectRef.current = nextRect;

    if (!firstRect) return;

    const flip = new FlipTransition(firstRect, nextRect, SPRING_PRESETS.snappy);
    const scheduler = new KinematicScheduler(
      (cb) => requestAnimationFrame(cb),
      (id) => cancelAnimationFrame(id)
    );

    return scheduler.register((_ts, dt) => {
      const { transform, done } = flip.step(dt);
      indicator.style.transformOrigin = '0 0';
      indicator.style.transform = `translate3d(${transform.translateX}px, ${transform.translateY}px, 0) scale(${transform.scaleX}, ${transform.scaleY})`;
      if (done) {
        indicator.style.transform = 'none';
      }
      return !done;
    });
  }, [selectedId, measureTriggerRelative]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const snapshot = ctx.bus.getSnapshot();
    const res = ctx.rovingEngine.handleKeyDown(e.key, snapshot.items, snapshot.focusedId);
    if (!res.handled || !res.nextFocusedId) return;

    e.preventDefault();
    ctx.bus.dispatch({
      type: 'FOCUS_TAB',
      sourceId: 'TabsList',
      timestamp: performance.now(),
      payload: { id: res.nextFocusedId },
    });

    ctx.triggerRefs.current.get(res.nextFocusedId)?.focus();

    if (res.shouldActivate) {
      ctx.bus.dispatch({
        type: 'SELECT_TAB',
        sourceId: 'TabsList',
        timestamp: performance.now(),
        payload: { id: res.nextFocusedId },
      });
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      onKeyDown={handleKeyDown}
      className={cn(
        'relative inline-flex items-center gap-1 rounded-xl bg-surface-sunken p-1 border border-white/[0.05]',
        className
      )}
    >
      {/* Píldora cinemática FLIP */}
      <div
        ref={indicatorRef}
        aria-hidden="true"
        className="pointer-events-none absolute rounded-lg bg-surface-raised sdk-specular-raised will-change-transform"
      />
      {children}
    </div>
  );
}

export function SpatialTabsTrigger({
  value,
  disabled = false,
  children,
  className,
}: {
  value: string;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const ctx = useContext(TabsContext)!;
  const isSelected = useBusSelector(ctx.bus, (s) => s.selectedId === value);
  const isFocused = useBusSelector(ctx.bus, (s) => s.focusedId === value);

  useEffect(() => {
    const scope = new SubscriptionScope();
    ctx.bus.dispatch({
      type: 'REGISTER_TAB',
      sourceId: value,
      timestamp: performance.now(),
      payload: { id: value, disabled },
    });
    scope.add(() =>
      ctx.bus.dispatch({
        type: 'UNREGISTER_TAB',
        sourceId: value,
        timestamp: performance.now(),
        payload: { id: value },
      })
    );
    return () => scope.dispose();
  }, [ctx.bus, value, disabled]);

  const ariaProps = buildTabTriggerSemantics({
    id: `tab-${value}`,
    panelId: `panel-${value}`,
    isSelected,
    isFocused,
    isDisabled: disabled,
    showFocusRing: isFocused,
  });

  return (
    <button
      ref={(el) => {
        if (el) ctx.triggerRefs.current.set(value, el);
        else ctx.triggerRefs.current.delete(value);
      }}
      type="button"
      disabled={disabled}
      onClick={() =>
        ctx.bus.dispatch({
          type: 'SELECT_TAB',
          sourceId: value,
          timestamp: performance.now(),
          payload: { id: value },
        })
      }
      {...ariaProps}
      className={cn(
        'relative z-10 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 outline-none sdk-focus-ring',
        isSelected ? 'text-white' : 'text-zinc-400 hover:text-zinc-200',
        disabled && 'opacity-45 cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}
```

## 6. Componente Compuesto 2: `<SpatialDialog>` con FSM Interrumpible y FocusTrap

El diálogo utiliza la máquina de estados finitos (`closed` $\rightarrow$ `opening` $\rightarrow$ `open` $\rightarrow$ `closing`) combinada con `FocusTrapStack` para garantizar que:
* Si el usuario presiona `Escape` mientras el modal apenas va al $40\%$ de su animación de apertura, el resorte **conserva su momento** e invierte suavemente hacia `closing` sin saltos ni desmontaje prematuro.
* El nodo permanece montado en el portal hasta que el integrador físico declara `isAtRest === true` en el estado `closing`.

```tsx
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FocusTrapStack } from '@sdk/core-a11y';
import { SPRING_PRESETS } from '@sdk/core-kinematics';
import { useSpringDriver } from '../runtime/use-spring-value';
import { SpatialSurface } from '../primitives/spatial-surface';

export interface SpatialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
}

export function SpatialDialog({ open, onOpenChange, title, children }: SpatialDialogProps) {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [shouldRender, setShouldRender] = React.useState(open);

  const { setTarget } = useSpringDriver(open ? 1 : 0, SPRING_PRESETS.spatial, (progress) => {
    const backdrop = backdropRef.current;
    const surface = surfaceRef.current;
    if (backdrop) {
      backdrop.style.opacity = `${Math.max(0, Math.min(1, progress))}`;
    }
    if (surface) {
      const scale = 0.94 + 0.06 * progress;
      const translateY = (1 - progress) * 14;
      surface.style.opacity = `${Math.max(0, Math.min(1, progress * 1.15))}`;
      surface.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale})`;
    }
    if (!open && progress <= 0.005) {
      setShouldRender(false);
    }
  });

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setShouldRender(true);
      setTarget(1, SPRING_PRESETS.spatial);
    } else {
      setTarget(0, SPRING_PRESETS.snappy);
    }
  }, [open, setTarget]);

  // Registro en FocusTrapStack LIFO mientras el diálogo esté visible
  useEffect(() => {
    if (!shouldRender || !open) return;

    const releaseTrap = FocusTrapStack.push({
      trapId: `dialog-${title}`,
      getFocusableNodes: () => {
        if (!surfaceRef.current) return [];
        return Array.from(
          surfaceRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
      },
      focusNode: (node) => (node as HTMLElement)?.focus?.(),
      returnFocusTo: previousFocusRef.current,
      onEscapeKeyDown: () => onOpenChange(false),
    });

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (FocusTrapStack.handleEscapeKey(`dialog-${title}`)) {
          e.preventDefault();
        }
      } else if (e.key === 'Tab') {
        if (FocusTrapStack.handleTabNavigation(`dialog-${title}`, document.activeElement, e.shiftKey)) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      releaseTrap();
    };
  }, [shouldRender, open, title, onOpenChange]);

  if (!shouldRender) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        ref={backdropRef}
        onClick={() => onOpenChange(false)}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm will-change-[opacity]"
      />
      <SpatialSurface
        ref={surfaceRef}
        elevation="overlay"
        interactiveLight
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="z-10 w-full max-w-md p-6 will-change-[transform,opacity]"
      >
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        <div className="mt-4">{children}</div>
      </SpatialSurface>
    </div>,
    document.body
  );
}
```

## 7. Criterios de Verificación y Benchmarking Web (Definition of Done)

Para dar por completada y validada la **Fase 5**, el paquete `@sdk/platform-web` debe superar las siguientes métricas en CI:

1. **Auditoría de Cero Re-renders**: En un test instrumentado con contador de renders de React, mover el puntero 500 veces sobre `<SpatialSurface interactiveLight>` y ejecutar una transición FLIP completa en `<SpatialTabs>` debe producir **0 renders adicionales** de los árboles hijos.
2. **Estabilidad Visual (CLS = 0.000)**: La transición FLIP de `<SpatialTabs>` y la apertura de `<SpatialDialog>` deben ejecutarse exclusivamente sobre capas compuestas (`transform` y `opacity`), registrando `Cumulative Layout Shift = 0` en Playwright/Lighthouse.
3. **Presupuesto de Tamaño**: El árbol compilado de `SpatialSurface` + `SpatialTabs` + `SpatialDialog` (excluyendo `react` y `react-dom`) debe mantenerse por debajo de **$14.0\text{ KB}$ gzipped**.