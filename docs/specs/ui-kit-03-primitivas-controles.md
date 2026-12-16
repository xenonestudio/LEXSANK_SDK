# UI Kit — Parte 3: Primitivas Interactivas y Controles de Entrada

## 1. Filosofía de Interacción Táctil y Respuesta Física

Los controles interactivos (`Button`, `Input`, `Switch`, `Checkbox`, `Slider`, `Badge`) son los puntos de contacto directo donde el usuario percibe la calidad física del SDK. Para evitar interfaces rígidas o artificiales, cada control obedece cuatro leyes de diseño visual y cinemático:

1. **Compresión Física Proporcional (*Tactile Micro-Squash*)**: Al presionar un control (`pointerdown`), este no se limita a cambiar de color; se comprime ligeramente hacia el plano del lienzo (`scale = 0.97` con resorte `snappy` $k=500, \zeta=0.78$) y atenúa su sombra de contacto, simulando resistencia mecánica real.
2. **Morfología Continua de Estados (*Stateful Morphing*)**: Cuando un botón entra en estado de carga (`loading`) o confirmación (`success`), su contenedor interpola su ancho mediante el motor **FLIP** (`FlipTransition` / `LookaheadScope`) en lugar de provocar un salto brusco en el layout circundante.
3. **Jerarquía de Luminancia y Croma en OKLCH**: Las variantes de acción (`primary`, `secondary`, `ghost`, `danger`) se distinguen por su energía perceptual y tratamiento de luz cenital, sin depender de bordes gruesos ni gradientes saturados agresivos.
4. **Anillo de Foco Interno Inviolable**: Todos los controles heredan el trazo de foco interno de $2\text{px}$ con canal separador de $1\text{px}$ (`InsetFocusRing`), manteniendo visibilidad total incluso dentro de grupos compactos o contenedores con `overflow: hidden`.

---

## 2. Catálogo y Anatomía de Controles

### 2.1 Botones Mutables (`SpatialButton`)

El botón se estructura en cuatro variantes semánticas diseñadas para convivir sobre las superficies $Z_0 \dots Z_4$:

| Variante | Superficie / Relleno (OKLCH Oscuro) | Tratamiento de Luz y Borde | Uso Recomendado |
| :--- | :--- | :--- | :--- |
| **`primary`** | `oklch(0.62 0.19 260)` *(Acento vibrante)* | Bisel superior `oklch(1 0 0 / 0.28)` + brillo radial al puntero + sombra coloreada sutil. | Acción principal única por vista o modal (ej. *Guardar*, *Desplegar*). |
| **`secondary`** | `surface.raised` (`oklch(0.21 0.014 260)`) | Bisel especular cenital `oklch(1 0 0 / 0.10)` + oclusión de contacto corta. | Acciones complementarias en tarjetas y barras de herramientas. |
| **`ghost`** | `transparent` $\rightarrow$ `oklch(1 0 0 / 0.06)` en *hover* | Sin bisel en reposo; revela superficie sutil únicamente al recibir atención. | Acciones terciarias, cierres de modal, botones de icono en tablas. |
| **`danger`** | `oklch(0.56 0.21 25)` *(Carmesí perceptual)* | Bisel superior `oklch(1 0 0 / 0.22)` + pulso de confirmación en acciones destructivas. | Eliminación irreversible, revocación de credenciales o reinicios. |

#### Máquina de Estados Visuales de `SpatialButton`
* **`idle`**: Escala $1.0$, luminosidad $L_0$.
* **`hover`**: Luminosidad $L_0 + 0.04$, croma $C_0 \times 1.05$, activación del halo radial por puntero.
* **`pressed`**: Escala $0.97$ (resorte `snappy`), luminosidad $L_0 - 0.03$, reducción del desplazamiento vertical de sombra.
* **`loading`**: Transición FLIP del contenido hacia un `Spinner` vectorial de $16\text{px}$ con etiqueta accesible `aria-busy="true"` y bloqueo de doble disparo.
* **`disabled`**: Croma reducido al $25\%$, opacidad estructural $\alpha = 0.50$, cursor `not-allowed` y escala bloqueada en $1.0$.

---

### 2.2 Campos de Entrada y Búsqueda (`SpatialInput`)

A diferencia de los botones (que emergen hacia el usuario), los campos de texto representan **cavidades receptivas** talladas en la superficie (`surface.sunken`, $Z_1$):

* **Geometría**: Altura vinculada a `--sdk-control-height` ($30\text{px} / 36\text{px} / 44\text{px}$), radio `radius.sm` ($8\text{px} / 8\text{dp}$) y *padding* horizontal de $12\text{px}$.
* **Tratamiento Óptico**:
  * **Reposo**: Fondo `surface.sunken` con sombra interna superior de $1\text{px}$ (`oklch(0 0 0 / 0.32)`) y micro-reflejo en el borde inferior (`oklch(1 0 0 / 0.06)`).
  * **Foco activo**: El borde superior transiciona suavemente al color de acento (`oklch(0.65 0.18 260)`) acompañado de un halo exterior difuso de $3\text{px}$ al $18\%$ de opacidad y el anillo interno de precisión.
  * **Estado de Error (`aria-invalid="true"`)**: Tinte de superficie `oklch(0.20 0.04 25)` con borde carmesí `oklch(0.62 0.20 25)` y mensaje explicativo vinculado por `aria-describedby`.
* **Ranuras (*Slots*) Integradas**: Soporte nativo para icono izquierdo (*leading icon*), sufijo técnico en `font.mono` (ej. `ms`, `GB`, `⌘K`) y botón de limpieza rápida con aparición por resorte.

---

### 2.3 Interruptores y Selectores Binarios (`SpatialSwitch` & `SpatialCheckbox`)

* **`SpatialSwitch`**:
  * **Pista (*Track*)**: Cápsula `radius.full` de $40 \times 22\text{px}$ (`comfortable`) sobre material `surface.sunken` en estado `off`, que interpola su luminosidad y croma hacia el acento primario en estado `on`.
  * **Pulgar (*Thumb*)**: Esfera elevada $Z_2$ de $18 \times 18\text{px}$ con bisel especular superior. Al activarse, viaja horizontalmente con el perfil de resorte `snappy` ($k=500, \zeta=0.78$) y experimenta un leve estiramiento elástico horizontal durante el pulso de presión (`width: 21px` mientras `pointerdown`).
* **`SpatialCheckbox`**:
  * **Caja**: Cuadrado de $18 \times 18\text{px}$ con radio `radius.xs` ($4\text{px} / 4\text{dp}$).
  * **Trazo Vectorial Animado**: La marca de verificación (`check`) o estado indeterminado (`minus`) se dibuja mediante interpolación de longitud de trazo (`stroke-dashoffset` en Web / `PathMeasure` en Skia) en $140\text{ ms}$, sincronizado con el cambio de fondo.

---

### 2.4 Deslizadores Físicos (`SpatialSlider`)

* **Pista (*Track*)**: Barra horizontal de $6\text{px}$ de grosor en `surface.sunken` con relleno activo en color de acento.
* **Cabezal (*Thumb*)**: Disco elevado de $18 \times 18\text{px}$ que se expande a $22 \times 22\text{px}$ al agarrarlo (`pointerdown`), proyectando un halo de oclusión ambiental más profundo y mostrando opcionalmente una burbuja flotante ($Z_3$) con el valor numérico en `JetBrains Mono` (`tabular-nums`) inclinada dinámicamente según la velocidad de arrastre.

---

### 2.5 Etiquetas de Estado (`SpatialBadge`)

Píldoras informativas compactas (`height: 22px`, `radius.xs` o `radius.full`, tipografía `type.caption` peso `500`) con paleta semántica calibrada en OKLCH para garantizar contraste AA tanto en oscuro como en claro:

| Semántica | Fondo (Modo Oscuro) | Texto / Borde Especular | Indicador Vivo Opcional |
| :--- | :--- | :--- | :--- |
| **`neutral`** | `oklch(0.24 0.010 260)` | `oklch(0.84 0.008 260)` | Punto estático gris |
| **`info`** | `oklch(0.24 0.060 250)` | `oklch(0.78 0.140 250)` | Pulso suave azul |
| **`success`** | `oklch(0.24 0.065 155)` | `oklch(0.78 0.150 155)` | Punto verde esmeralda |
| **`warning`** | `oklch(0.26 0.075 75)` | `oklch(0.82 0.155 75)` | Punto ámbar |
| **`danger`** | `oklch(0.24 0.075 25)` | `oklch(0.78 0.165 25)` | Pulso rápido carmesí |

---

## 3. Implementación de Referencia en Web (`SpatialButton` & `SpatialSwitch`)

```tsx
import React, { useRef } from 'react';
import { SPRING_PRESETS } from '@sdk/core-kinematics';
import { useSpringDriver } from '../runtime/use-spring-value';
import { cn } from '../utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface SpatialButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  children: React.ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary:
    'bg-[oklch(0.60_0.19_260)] hover:bg-[oklch(0.64_0.20_260)] text-white shadow-[inset_0_1px_0_0_oklch(1_0_0/0.28),0_2px_8px_-2px_oklch(0.55_0.22_260/0.45)]',
  secondary:
    'bg-surface-raised hover:bg-[oklch(0.21_0.014_260)] text-zinc-100 sdk-surface-raised',
  ghost:
    'bg-transparent hover:bg-white/[0.06] text-zinc-300 hover:text-white',
  danger:
    'bg-[oklch(0.55_0.21_25)] hover:bg-[oklch(0.59_0.22_25)] text-white shadow-[inset_0_1px_0_0_oklch(1_0_0/0.24),0_2px_8px_-2px_oklch(0.50_0.22_25/0.45)]',
};

export const SpatialButton = React.forwardRef<HTMLButtonElement, SpatialButtonProps>(
  ({ variant = 'primary', loading = false, disabled = false, className, children, ...props }, ref) => {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const isInactive = disabled || loading;

    // Driver físico imperativo: 0 re-renders durante la compresión táctil
    const { setTarget } = useSpringDriver(1, SPRING_PRESETS.snappy, (scale) => {
      if (buttonRef.current) {
        buttonRef.current.style.transform = `scale3d(${scale}, ${scale}, 1)`;
      }
    });

    return (
      <button
        ref={(el) => {
          buttonRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        type="button"
        disabled={isInactive}
        aria-busy={loading || undefined}
        onPointerDown={(e) => {
          if (!isInactive) setTarget(0.965, SPRING_PRESETS.snappy);
          props.onPointerDown?.(e);
        }}
        onPointerUp={(e) => {
          setTarget(1, SPRING_PRESETS.snappy);
          props.onPointerUp?.(e);
        }}
        onPointerLeave={(e) => {
          setTarget(1, SPRING_PRESETS.snappy);
          props.onPointerLeave?.(e);
        }}
        className={cn(
          'relative inline-flex items-center justify-center gap-2 rounded-lg px-3.5 font-medium text-[13px] select-none outline-none transition-colors duration-150 will-change-transform sdk-focus-ring',
          'h-[var(--sdk-control-height,2.25rem)]',
          VARIANT_STYLES[variant],
          isInactive && 'opacity-50 cursor-not-allowed pointer-events-none',
          className
        )}
        {...props}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        )}
        <span>{children}</span>
      </button>
    );
  }
);
SpatialButton.displayName = 'SpatialButton';
```

---

## 4. Implementación de Referencia en Android (`SpatialButton` en Jetpack Compose)

En Android, se utiliza `MutableInteractionSource` para detectar el estado de presión táctil en tiempo real y conducir la escala dentro de `graphicsLayer` con **0 recomposiciones** del contenido interno:

```kotlin
package com.sdk.designsystem.ui.controls

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.sdk.designsystem.ui.materials.sdkSpecularBevel
import com.sdk.designsystem.ui.typography.LocalSdkDensity

enum class SpatialButtonVariant { Primary, Secondary, Ghost, Danger }

@Composable
fun SpatialButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: SpatialButtonVariant = SpatialButtonVariant.Primary,
    enabled: Boolean = true,
    content: @Composable () -> Unit
) {
    val densityMetrics = LocalSdkDensity.current
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()

    // Resorte calibrado con dampingRatio = 0.78f y stiffness = 500f (snappy)
    val scale by animateFloatAsState(
        targetValue = if (isPressed && enabled) 0.965f else 1f,
        animationSpec = spring(dampingRatio = 0.78f, stiffness = 500f),
        label = "SpatialButtonScale"
    )

    val containerColor = when (variant) {
        SpatialButtonVariant.Primary -> Color(0xFF4F6EF7)
        SpatialButtonVariant.Secondary -> Color(0xFF1E212B)
        SpatialButtonVariant.Ghost -> Color.Transparent
        SpatialButtonVariant.Danger -> Color(0xFFDC3545)
    }

    val shape = RoundedCornerShape(8.dp)

    Box(
        modifier = modifier
            .height(densityMetrics.controlHeight)
            .defaultMinSize(minWidth = 64.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                alpha = if (enabled) 1f else 0.50f
            }
            .clip(shape)
            .background(containerColor)
            .then(
                if (variant != SpatialButtonVariant.Ghost) {
                    Modifier.sdkSpecularBevel(cornerRadius = 8.dp, topHighlightAlpha = 0.24f)
                } else {
                    Modifier
                }
            )
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick
            )
            .padding(horizontal = 14.dp),
        contentAlignment = Alignment.Center
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            content()
        }
    }
}
```

---

## 5. Reglas de Ergonomía Visual y Accesibilidad en Controles

1. **Área Táctil Mínima Garantizada**: Incluso cuando el modo de densidad `compact` renderiza visualmente un botón o switch de $30\text{px}$ de alto, el área interactiva (*hit slop*) debe expandirse invisiblemente hasta alcanzar al menos $44 \times 44\text{px}$ en Web táctil y $48 \times 48\text{dp}$ en Android.
2. **Prohibición de Placeholder como Etiqueta Única**: Todo `SpatialInput` debe asociar un `<label>` visible o `aria-label` explícito; el texto *placeholder* (`text.tertiary`) se reserva exclusivamente para ejemplos de formato (ej. `"ej. 120.00"`).
3. **Coherencia de Estados Deshabilitados**: Un control deshabilitado nunca debe capturar eventos de puntero (`pointer-events: none` / `enabled = false`) ni mostrar efectos de iluminación radial al pasar el cursor, comunicando inequívocamente su inactividad.