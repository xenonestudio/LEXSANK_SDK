# Fase 4: Contratos de Accesibilidad, Gestión de Foco y Ergonomía (`@sdk/core-a11y`)

## 1. Propósito y Fronteras Arquitectónicas

El paquete `@sdk/core-a11y` garantiza que la sofisticación cinemática y visual del SDK nunca comprometa la operabilidad por teclado, lectores de pantalla o preferencias de confort neurológico del usuario. Al igual que `core-bus` y `core-kinematics`, este módulo es **agnóstico al motor de renderizado**: modela la semántica, el orden de tabulación y las trampas de foco como estructuras de datos puras que luego se proyectan sobre atributos `WAI-ARIA` en Web y `SemanticsPropertyReceiver` en Jetpack Compose.

Sus cinco pilares técnicos son:

1. **Roving Tabindex Determinista**: Gestión de navegación direccional (`ArrowKeys`, `Home`, `End`, *typeahead* por caracteres) en grupos compuestos (`Tabs`, `Menu`, `Select`, `RadioGroup`, `Toolbar`), manteniendo un único punto de entrada en el orden secuencial de tabulación.
2. **Pila LIFO de Contención y Restauración de Foco (*Focus Trap Stack*)**: Aislamiento estricto del foco dentro de capas modales (`surface.overlay`, `surface.top`) con retorno garantizado al elemento disparador original incluso si el árbol visual muta.
3. **Puente Semántico Polimórfico (*ARIA & Compose Semantics Bridge*)**: Generación automática de roles, relaciones (`aria-controls`, `aria-labelledby`, `aria-activedescendant`) y estados vivos (`aria-expanded`, `aria-selected`, `aria-disabled`) directamente desde la máquina de estados del `ReactiveBus`.
4. **Geometría de Indicador de Foco Interno (*Inset Focus Ring*)**: Especificación de renderizado interno que evita recortes en contenedores con `overflow: hidden` / `clipToBounds()`, asegurando un contraste mínimo perceptual $\Delta L \ge 0.45$ en OKLCH.
5. **Adaptador de Reducción de Movimiento (*Reduced Motion Governor*)**: Interceptación automática de `prefers-reduced-motion` (Web) y `ANIMATOR_DURATION_SCALE` (Android) para conmutar el motor cinemático al perfil `instant` con fundido seguro.

---

## 2. Estructura Interna del Paquete `@sdk/core-a11y`

```text
packages/core-a11y/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts                     # Exportaciones públicas del módulo de accesibilidad
    ├── types.ts                     # Roles semánticos, modos de activación y contratos de foco
    ├── roving-tabindex.ts           # Motor de navegación direccional y búsqueda por teclado (typeahead)
    ├── focus-trap-stack.ts          # Gestor global LIFO de trampas modales y restauración de foco
    ├── semantics-bridge.ts          # Proyector de estado FSM hacia WAI-ARIA y Compose Semantics
    ├── motion-preferences.ts        # Observador multiplataforma de preferencias de movimiento reducido
    └── __tests__/
        ├── roving-tabindex.spec.ts  # Pruebas de navegación circular, ítems deshabilitados y typeahead
        ├── focus-trap-stack.spec.ts # Verificación de modales anidados y restauración de foco
        └── semantics-bridge.spec.ts # Auditoría de atributos ARIA según estado del bus
```

---

## 3. Contratos Semánticos y Tipos (`types.ts`)

```typescript
export type Orientation = 'horizontal' | 'vertical' | 'both';

export type ActivationMode =
  /** Mover el foco con flechas selecciona inmediatamente el ítem (ej. Tabs simples) */
  | 'automatic'
  /** Mover el foco desplaza el anillo visual; Enter/Space confirman selección (ej. Menus, Select) */
  | 'manual';

export interface FocusableItemDescriptor {
  readonly id: string;
  readonly disabled: boolean;
  /** Texto visible usado para búsqueda rápida al teclear caracteres (typeahead) */
  readonly textValue?: string;
}

export interface RovingFocusConfig {
  readonly orientation: Orientation;
  readonly activationMode: ActivationMode;
  /** Si es true, al llegar al último ítem con ArrowDown/Right vuelve al primero */
  readonly loop: boolean;
  /** Soporte para escritura rápida (ej. presionar 'M' salta a 'México' en un Select) */
  readonly enableTypeahead: boolean;
}

export interface SemanticAriaSnapshot {
  readonly role: string;
  readonly tabIndex: 0 | -1;
  readonly 'aria-disabled'?: boolean;
  readonly 'aria-selected'?: boolean;
  readonly 'aria-expanded'?: boolean;
  readonly 'aria-checked'?: boolean | 'mixed';
  readonly 'aria-haspopup'?: 'menu' | 'listbox' | 'dialog' | 'true';
  readonly 'aria-controls'?: string;
  readonly 'aria-labelledby'?: string;
  readonly 'aria-activedescendant'?: string;
  readonly 'data-focus-visible'?: boolean;
}
```

---

## 4. Motor Roving Tabindex y Typeahead (`roving-tabindex.ts`)

El controlador `RovingTabindexEngine` recibe el teclado normalizado (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Home`, `End` o caracteres alfanuméricos) y calcula deterministamente cuál debe ser el siguiente `focusedId`, saltando automáticamente cualquier ítem con `disabled: true`.

```typescript
import { FocusableItemDescriptor, RovingFocusConfig } from './types';

export interface RovingNavigationResult {
  readonly nextFocusedId: string | null;
  readonly shouldActivate: boolean;
  readonly handled: boolean;
}

export class RovingTabindexEngine {
  private typeaheadBuffer = '';
  private lastKeyTimestamp = 0;
  private readonly typeaheadTimeoutMs = 650;

  constructor(private readonly config: RovingFocusConfig) {}

  public handleKeyDown(
    key: string,
    items: ReadonlyArray<FocusableItemDescriptor>,
    currentFocusedId: string | null,
    isRtl = false
  ): RovingNavigationResult {
    const enabledItems = items.filter((item) => !item.disabled);
    if (enabledItems.length === 0) {
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    }

    const currentIndex = enabledItems.findIndex((item) => item.id === currentFocusedId);

    // Normalización de dirección horizontal considerando idiomas RTL (Right-to-Left)
    const prevHorizontalKey = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const nextHorizontalKey = isRtl ? 'ArrowLeft' : 'ArrowRight';

    const isHorizontal =
      this.config.orientation === 'horizontal' || this.config.orientation === 'both';
    const isVertical =
      this.config.orientation === 'vertical' || this.config.orientation === 'both';

    let targetIndex: number | null = null;

    if ((isHorizontal && key === nextHorizontalKey) || (isVertical && key === 'ArrowDown')) {
      targetIndex = this.computeNextIndex(currentIndex, 1, enabledItems.length);
    } else if ((isHorizontal && key === prevHorizontalKey) || (isVertical && key === 'ArrowUp')) {
      targetIndex = this.computeNextIndex(currentIndex, -1, enabledItems.length);
    } else if (key === 'Home') {
      targetIndex = 0;
    } else if (key === 'End') {
      targetIndex = enabledItems.length - 1;
    } else if (key === 'Enter' || key === ' ') {
      if (currentFocusedId && enabledItems.some((i) => i.id === currentFocusedId)) {
        return {
          nextFocusedId: currentFocusedId,
          shouldActivate: true,
          handled: true,
        };
      }
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    } else if (this.config.enableTypeahead && key.length === 1 && !key.match(/\s/)) {
      const matched = this.findTypeaheadMatch(key, enabledItems, currentIndex);
      if (matched) {
        return {
          nextFocusedId: matched.id,
          shouldActivate: this.config.activationMode === 'automatic',
          handled: true,
        };
      }
    }

    if (targetIndex === null) {
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    }

    const nextItem = enabledItems[targetIndex];
    return {
      nextFocusedId: nextItem.id,
      shouldActivate: this.config.activationMode === 'automatic',
      handled: true,
    };
  }

  private computeNextIndex(currentIndex: number, delta: 1 | -1, total: number): number {
    if (currentIndex === -1) {
      return delta === 1 ? 0 : total - 1;
    }
    const rawNext = currentIndex + delta;
    if (this.config.loop) {
      return (rawNext + total) % total;
    }
    return Math.max(0, Math.min(total - 1, rawNext));
  }

  private findTypeaheadMatch(
    char: string,
    enabledItems: ReadonlyArray<FocusableItemDescriptor>,
    currentIndex: number
  ): FocusableItemDescriptor | null {
    const now = performance.now();
    if (now - this.lastKeyTimestamp > this.typeaheadTimeoutMs) {
      this.typeaheadBuffer = '';
    }
    this.lastKeyTimestamp = now;
    this.typeaheadBuffer += char.toLowerCase();

    // Buscamos empezando desde el elemento siguiente al foco actual (búsqueda circular)
    const startIdx = currentIndex >= 0 ? (currentIndex + 1) % enabledItems.length : 0;
    const ordered = [
      ...enabledItems.slice(startIdx),
      ...enabledItems.slice(0, startIdx),
    ];

    return (
      ordered.find((item) =>
        item.textValue?.trim().toLowerCase().startsWith(this.typeaheadBuffer)
      ) ?? null
    );
  }
}
```

---

## 5. Pila LIFO de Contención y Restauración de Foco (`focus-trap-stack.ts`)

Cuando múltiples capas modales se apilan (por ejemplo, un `Dialog` abre un `Popover` de confirmación y este a su vez un `Select`), solo la capa superior (*topmost*) debe capturar la navegación de teclado (`Tab` y `Escape`). El `FocusTrapStack` coordina esta jerarquía globalmente.

```typescript
export interface FocusTrapEntry {
  readonly trapId: string;
  /** Devuelve la lista ordenada de nodos enfocables dentro de la capa modal */
  readonly getFocusableNodes: () => ReadonlyArray<unknown>;
  /** Enfoca un nodo específico de la plataforma (HTMLElement.focus() o FocusRequester.requestFocus()) */
  readonly focusNode: (node: unknown) => void;
  /** Referencia al nodo que tenía el foco antes de abrirse esta capa */
  readonly returnFocusTo: unknown | null;
  /** Callback ejecutado cuando el usuario presiona Escape en la capa superior */
  readonly onEscapeKeyDown?: () => void;
}

export class FocusTrapStack {
  private static readonly stack: FocusTrapEntry[] = [];

  public static push(entry: FocusTrapEntry): () => void {
    // Evita duplicados si se re-registra el mismo trapId
    const existingIdx = this.stack.findIndex((item) => item.trapId === entry.trapId);
    if (existingIdx !== -1) {
      this.stack.splice(existingIdx, 1);
    }

    this.stack.push(entry);

    // Enfoca automáticamente el primer nodo interactivo disponible de la nueva capa
    const nodes = entry.getFocusableNodes();
    if (nodes.length > 0) {
      entry.focusNode(nodes[0]);
    }

    return () => this.remove(entry.trapId);
  }

  public static remove(trapId: string): void {
    const idx = this.stack.findIndex((item) => item.trapId === trapId);
    if (idx === -1) return;

    const isTopMost = idx === this.stack.length - 1;
    const [removed] = this.stack.splice(idx, 1);

    // Solo restauramos el foco si la capa cerrada era la capa activa superior
    if (isTopMost && removed.returnFocusTo) {
      removed.focusNode(removed.returnFocusTo);
    }
  }

  public static isTopMost(trapId: string): boolean {
    if (this.stack.length === 0) return false;
    return this.stack[this.stack.length - 1].trapId === trapId;
  }

  /**
   * Intercepta la tecla Tab / Shift+Tab en la capa superior para mantener el ciclo cerrado.
   * Retorna true si el evento fue consumido por la trampa.
   */
  public static handleTabNavigation(
    trapId: string,
    activeNode: unknown,
    shiftKey: boolean
  ): boolean {
    if (!this.isTopMost(trapId)) return false;

    const topTrap = this.stack[this.stack.length - 1];
    const nodes = topTrap.getFocusableNodes();
    if (nodes.length === 0) return true;

    const firstNode = nodes[0];
    const lastNode = nodes[nodes.length - 1];

    if (shiftKey) {
      if (activeNode === firstNode || !nodes.includes(activeNode)) {
        topTrap.focusNode(lastNode);
        return true;
      }
    } else {
      if (activeNode === lastNode || !nodes.includes(activeNode)) {
        topTrap.focusNode(firstNode);
        return true;
      }
    }

    return false;
  }

  public static handleEscapeKey(trapId: string): boolean {
    if (!this.isTopMost(trapId)) return false;
    const topTrap = this.stack[this.stack.length - 1];
    topTrap.onEscapeKeyDown?.();
    return true;
  }
}
```

---

## 6. Puente Semántico Polimórfico (`semantics-bridge.ts`)

El `SemanticsBridge` traduce el estado lógico del `ReactiveBus` en propiedades semánticas listas para ser inyectadas en el DOM (`{...ariaProps}`) o consumidas en Jetpack Compose (`Modifier.semantics { ... }`), eliminando errores humanos como olvidar actualizar `aria-expanded` o desincronizar `aria-controls`.

```typescript
import { SemanticAriaSnapshot } from './types';

export interface TabTriggerSemanticsInput {
  readonly id: string;
  readonly panelId: string;
  readonly isSelected: boolean;
  readonly isFocused: boolean;
  readonly isDisabled: boolean;
  readonly showFocusRing: boolean;
}

export function buildTabTriggerSemantics(input: TabTriggerSemanticsInput): SemanticAriaSnapshot {
  return {
    role: 'tab',
    tabIndex: input.isFocused && !input.isDisabled ? 0 : -1,
    'aria-selected': input.isSelected,
    'aria-disabled': input.isDisabled || undefined,
    'aria-controls': input.panelId,
    'data-focus-visible': input.showFocusRing || undefined,
  };
}

export interface OverlayTriggerSemanticsInput {
  readonly triggerId: string;
  readonly overlayId: string;
  readonly isOpen: boolean;
  readonly isDisabled: boolean;
  readonly popupType: 'menu' | 'listbox' | 'dialog';
  readonly showFocusRing: boolean;
}

export function buildOverlayTriggerSemantics(
  input: OverlayTriggerSemanticsInput
): SemanticAriaSnapshot {
  return {
    role: 'button',
    tabIndex: input.isDisabled ? -1 : 0,
    'aria-haspopup': input.popupType,
    'aria-expanded': input.isOpen,
    'aria-controls': input.isOpen ? input.overlayId : undefined,
    'aria-disabled': input.isDisabled || undefined,
    'data-focus-visible': input.showFocusRing || undefined,
  };
}
```

### Equivalencia Directa en Jetpack Compose (`SemanticsPropertyReceiver`)

En Android (`platform-android`), estas mismas propiedades se mapean de forma simétrica sobre los modificadores nativos de accesibilidad de Compose:

```kotlin
fun Modifier.applyTabTriggerSemantics(
    isSelected: Boolean,
    isDisabled: Boolean,
    onSelect: () -> Unit
): Modifier = this.semantics(mergeDescendants = true) {
    role = Role.Tab
    selected = isSelected
    if (isDisabled) {
        disabled()
    }
    onClick(label = null) {
        if (!isDisabled) {
            onSelect()
            true
        } else {
            false
        }
    }
}
```

---

## 7. Gobernador de Reducción de Movimiento y Contraste (`motion-preferences.ts`)

Este módulo conecta las preferencias del sistema operativo con el motor `@sdk/core-kinematics` de la Fase 3, asegurando que si el usuario activa la reducción de movimiento, todas las transiciones conmuten automáticamente al perfil `instant` sin perder coherencia de estado.

```typescript
import { KinematicProfile } from '@sdk/core-bus';

export interface AccessibilityEnvironment {
  readonly prefersReducedMotion: boolean;
  readonly prefersHighContrast: boolean;
  readonly isKeyboardNavigationActive: boolean;
}

export class AccessibilityGovernor {
  private env: AccessibilityEnvironment = {
    prefersReducedMotion: false,
    prefersHighContrast: false,
    isKeyboardNavigationActive: false,
  };

  private readonly listeners = new Set<(env: AccessibilityEnvironment) => void>();

  public getEnvironment(): Readonly<AccessibilityEnvironment> {
    return this.env;
  }

  public updateEnvironment(partial: Partial<AccessibilityEnvironment>): void {
    const next = { ...this.env, ...partial };
    if (
      next.prefersReducedMotion === this.env.prefersReducedMotion &&
      next.prefersHighContrast === this.env.prefersHighContrast &&
      next.isKeyboardNavigationActive === this.env.isKeyboardNavigationActive
    ) {
      return;
    }
    this.env = next;
    for (const listener of this.listeners) {
      listener(this.env);
    }
  }

  /**
   * Resuelve el perfil cinemático efectivo respetando las preferencias del usuario.
   * Si prefersReducedMotion está activo, degrada cualquier física oscilatoria a 'instant'.
   */
  public resolveKinematicProfile(requested: KinematicProfile): KinematicProfile {
    if (this.env.prefersReducedMotion) {
      return 'instant';
    }
    return requested;
  }

  public subscribe(listener: (env: AccessibilityEnvironment) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
```

### Especificación Visual del Anillo de Foco Interno (*Inset Focus Ring*)

Para evitar que los contenedores con `overflow: hidden` (Web) o `Modifier.clip(...)` (Android) recorten el indicador de foco:

* **Web (Tailwind CSS v4)**:
  ```css
  /* Aplicado únicamente cuando [data-focus-visible="true"] */
  .sdk-focus-ring {
    box-shadow:
      inset 0 0 0 1px var(--color-surface-canvas),
      inset 0 0 0 3px var(--color-focus-ring);
  }
  ```
* **Android (Jetpack Compose `drawWithContent`)**:
  ```kotlin
  fun Modifier.sdkInsetFocusRing(
      isFocused: Boolean,
      ringColor: Color,
      gapColor: Color,
      cornerRadius: Dp = 12.dp
  ): Modifier = this.drawWithContent {
      drawContent()
      if (isFocused) {
          val gapStroke = 1.dp.toPx()
          val ringStroke = 2.dp.toPx()
          val radius = cornerRadius.toPx()
          // Anillo separador de contraste
          drawRoundRect(
              color = gapColor,
              size = size,
              cornerRadius = CornerRadius(radius, radius),
              style = Stroke(width = gapStroke)
          )
          // Anillo de foco interno de 2dp
          drawRoundRect(
              color = ringColor,
              topLeft = Offset(gapStroke, gapStroke),
              size = Size(size.width - gapStroke * 2, size.height - gapStroke * 2),
              cornerRadius = CornerRadius(maxOf(0f, radius - gapStroke), maxOf(0f, radius - gapStroke)),
              style = Stroke(width = ringStroke)
          )
      }
  }
  ```

---

## 8. Criterios de Verificación y Auditoría WCAG 2.2 AA (Definition of Done)

Para dar por completada y validada la **Fase 4**, el paquete `@sdk/core-a11y` debe superar las siguientes verificaciones automatizadas:

1. **Navegación Roving Tabindex y Typeahead**:
   * Verificar que en una lista de 10 ítems donde los índices 2 y 5 tienen `disabled: true`, `ArrowDown` salta directamente de `1 -> 3` y de `4 -> 6`.
   * Verificar que escribir `"ca"` en menos de $650\text{ ms}$ mueve el foco al primer ítem habilitado cuyo `textValue` comience por `"ca"`, ignorando ítems deshabilitados.
2. **Contención de Foco Anidada (*Nested Focus Traps*)**:
   * Apilar `Trap A` y `Trap B`. Verificar que `FocusTrapStack.handleTabNavigation('trap-a', ...)` retorna `false` (inactivo) mientras `Trap B` esté en la cima, y que al hacer `remove('trap-b')` el foco retorna exactamente al disparador de `Trap B` y `Trap A` recupera el control.
3. **Invarianza de Contraste y Reducción de Movimiento**:
   * Verificar que `AccessibilityGovernor.resolveKinematicProfile('elastic')` retorna `'instant'` cuando `prefersReducedMotion === true`.
   * Verificar en auditoría automática (`axe-core` en Web y `AccessibilityChecks` en Compose UI Test) **0 violaciones críticas o serias** de WCAG 2.2 AA.