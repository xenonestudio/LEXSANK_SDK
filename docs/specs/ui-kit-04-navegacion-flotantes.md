# UI Kit — Parte 4: Navegación Espacial y Contenedores Flotantes

## 1. Filosofía Espacial: Continuidad de Origen y Flotabilidad Física

En los sistemas de interfaz modernos, la navegación y los contenedores superpuestos no deben comportarse como recortes estáticos que aparecen repentinamente sobre la pantalla. El SDK gobierna todos los elementos de navegación y contención mediante tres principios visuales:

1. **Continuidad de Origen (*Origin-Aware Morphing*)**: Todo menú contextual (`Popover`), tarjeta expandible (`ExpandableCard`) o diálogo modal (`SpatialDialog`) nace geométricamente desde las coordenadas exactas del elemento disparador (`triggerId`) o se despliega manteniendo la escala de los elementos hijos intacta mediante contra-escala inversa FLIP.
2. **Flotabilidad Aerodinámica (*Scroll-Linked Kinematics*)**: Las barras de navegación superiores (`FloatingNavbar`) y los muelles inferiores (`FloatingDock`) responden continuamente al vector de velocidad del scroll ($\vec{v}_{\text{scroll}}$): se retraen fuera del viewport cuando el usuario desciende leyendo contenido y reaparecen con inercia de resorte `fluid` ($k=320, \zeta=0.89$) al detectar intención de ascenso.
3. **Jerarquía de Planos Translúcidos**: Los contenedores flotantes habitan exclusivamente en los planos $Z_3$ (`surface.floating`, blur $16\text{px}$) y $Z_4$ (`surface.overlay`, blur $32\text{px}$), acompañados por un velo de aislamiento (`backdrop`) que atenúa el contraste del plano $Z_0$ para dirigir la atención sin desorientar espacialmente al usuario.

---

## 2. Catálogo de Componentes de Navegación y Contención

### 2.1 Muelle Flotante Magnético (`FloatingDock`)
Inspirado en superficies de control táctil de alta precisión, el `FloatingDock` agrupa acciones principales en una cápsula suspendida (`radius.full` o `radius.xl`) a $16\text{px}/16\text{dp}$ del borde inferior de la pantalla:

* **Material**: `surface.floating` ($Z_3$) con bisel especular superior de $1\text{px}$ (`oklch(1 0 0 / 0.16)`) y sombra atmosférica amplia.
* **Magnificación Física por Proximidad (Web / Puntero)**: Al desplazar el cursor horizontalmente sobre el dock, cada ítem calcula su distancia $d$ al puntero y escala suavemente según una campana gaussiana ($S_{\max} = 1.35$, radio $\sigma = 90\text{px}$), desplazando lateralmente a sus vecinos para mantener un canal constante de $8\text{px}$ sin superposiciones.
* **Comportamiento Táctil (Android / Móvil)**: En pantallas táctiles sin hover, el dock sustituye la magnificación por una píldora activa FLIP que se desliza entre iconos con deformación elástica sutil proporcional a la velocidad de cambio.

### 2.2 Barra de Navegación Reactiva al Scroll (`FloatingNavbar`)
* **Geometría**: Contenedor flotante centrado (`max-width: 720px`, altura $52\text{px}$, `radius.full`) separado $12\text{px}$ del borde superior.
* **Estados Cinemáticos**:
  * **En reposo superior (`scrollY < 24px`)**: Transparencia elevada ($65\%$), borde especular sutil.
  * **Lectura descendente (`velocityY > +120px/s`)**: Traslación vertical `translateY(-130%)` con resorte `snappy`, liberando el $100\%$ del área visual.
  * **Intención de retorno (`velocityY < -60px/s`)**: Reaparición inmediata en `translateY(0)` con opacidad de material incrementada al $88\%$ para asegurar legibilidad sobre cualquier contenido subyacente.

### 2.3 Tarjetas Bento Expandibles (`ExpandableBentoCard`)
Permite inspeccionar el detalle de una celda Bento sin abandonar el contexto de la página:
1. **Estado Colapsado ($Z_2$)**: Celda integrada en la retícula Bento con `layoutId` único.
2. **Transición FLIP ($Z_2 \rightarrow Z_4$)**: Al pulsar la tarjeta, se captura su rectángulo inicial $R_0$, se proyecta un *backdrop* translúcido (`oklch(0 0 0 / 0.65)`) y la tarjeta vuela hacia el centro de la pantalla ($R_1$, ancho máximo $640\text{px}$, `radius.xl`) interpolando posición, dimensiones y radio de borde de forma síncrona.
3. **Protección Tipográfica**: El título y los iconos principales conservan su tamaño real durante toda la trayectoria mediante contra-escala inversa, mientras los bloques de contenido extendido aparecen con un *fade-in* escalonado una vez superado el $60\%$ de la trayectoria.

### 2.4 Hojas Inferiores Gestuales (`SpatialBottomSheet`)
Componente esencial para paridad móvil en Android y viewports estrechos en Web:
* **Anatomía Visual**: Superficie `surface.overlay` ($Z_4$) con esquinas superiores pronunciadas (`radius.xl` = $24\text{dp}$) y un tirador físico (*drag handle*) centrado de $36 \times 4\text{dp}$ en `oklch(1 0 0 / 0.24)`.
* **Física de Arrastre y Anclajes (*Detents*)**: Soporta puntos de anclaje configurables (ej. `peek = 45%`, `expanded = 92%`, `closed = 0%`). Al soltar el gesto (`pointerup`), el motor cinemático proyecta la posición final usando la velocidad de lanzamiento ($v_{\text{release}}$) para decidir el anclaje destino, aplicando efecto de banda elástica (*rubber-banding* logarítmico) si el usuario intenta arrastrar más allá del límite superior.

### 2.5 Paleta de Comandos (`SpatialCommandPalette`)
* **Plano Visual**: Nivel máximo $Z_5$ (`surface.top`) con desenfoque de $48\text{px}$, ancho $580\text{px}$ y posicionamiento anclado al tercio superior de la pantalla (`top: 18vh`) para evitar saltos verticales cuando la lista de resultados filtrados cambia de altura.
* **Navegación**: Integración directa con `RovingTabindexEngine` (Fase 4), resaltando el ítem activo con una barra lateral de acento de $3\text{px}$ y fondo `oklch(1 0 0 / 0.08)` que se desliza mediante FLIP entre resultados.

---

## 3. Implementación de Referencia en Web (`FloatingDock` con Magnificación Física)

```tsx
import React, { useRef, useEffect } from 'react';
import { SPRING_PRESETS, KinematicScheduler, KinematicParticle, stepSpringParticle } from '@sdk/core-kinematics';
import { cn } from '../utils/cn';

export interface DockItem {
  readonly id: string;
  readonly label: string;
  readonly icon: React.ReactNode;
  readonly active?: boolean;
  readonly onClick: () => void;
}

export interface FloatingDockProps {
  items: ReadonlyArray<DockItem>;
  className?: string;
}

export function FloatingDock({ items, className }: FloatingDockProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const particlesRef = useRef<KinematicParticle[]>([]);

  // Inicializamos una partícula de resorte por cada ítem del dock
  if (particlesRef.current.length !== items.length) {
    particlesRef.current = items.map(() => ({
      position: 1,
      velocity: 0,
      target: 1,
      config: SPRING_PRESETS.snappy,
      isAtRest: true,
    }));
  }

  useEffect(() => {
    const dockEl = dockRef.current;
    if (!dockEl) return;

    const scheduler = new KinematicScheduler(
      (cb) => requestAnimationFrame(cb),
      (id) => cancelAnimationFrame(id)
    );

    const unregister = scheduler.register((_ts, dt) => {
      let anyActive = false;
      particlesRef.current.forEach((p, idx) => {
        if (!p.isAtRest) {
          stepSpringParticle(p, dt);
          anyActive = true;
        }
        const btn = itemRefs.current[idx];
        if (btn) {
          const scale = p.position;
          const sizePx = 40 * scale;
          btn.style.width = `${sizePx}px`;
          btn.style.height = `${sizePx}px`;
        }
      });
      return anyActive;
    });

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const sigma = 85; // Radio de influencia magnética en px

      itemRefs.current.forEach((btn, idx) => {
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        const centerX = rect.left + rect.width * 0.5;
        const dist = Math.abs(e.clientX - centerX);
        const gaussian = Math.exp(-(dist * dist) / (2 * sigma * sigma));
        const targetScale = 1 + gaussian * 0.38;

        const p = particlesRef.current[idx];
        p.target = targetScale;
        p.isAtRest = false;
      });
      scheduler.wake();
    };

    const handlePointerLeave = () => {
      particlesRef.current.forEach((p) => {
        p.target = 1;
        p.isAtRest = false;
      });
      scheduler.wake();
    };

    dockEl.addEventListener('pointermove', handlePointerMove, { passive: true });
    dockEl.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      dockEl.removeEventListener('pointermove', handlePointerMove);
      dockEl.removeEventListener('pointerleave', handlePointerLeave);
      unregister();
    };
  }, [items.length]);

  return (
    <nav
      ref={dockRef}
      aria-label="Navegación rápida"
      className={cn(
        'fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-end gap-2 rounded-full px-3 py-2 sdk-surface-floating sdk-material-grain',
        className
      )}
    >
      {items.map((item, idx) => (
        <button
          key={item.id}
          ref={(el) => {
            itemRefs.current[idx] = el;
          }}
          type="button"
          aria-label={item.label}
          aria-current={item.active ? 'page' : undefined}
          onClick={item.onClick}
          style={{ width: '40px', height: '40px' }}
          className={cn(
            'relative flex items-center justify-center rounded-full bg-surface-raised/90 text-zinc-200 hover:text-white transition-colors outline-none sdk-focus-ring sdk-specular-raised',
            item.active && 'ring-1 ring-[oklch(0.65_0.19_260)] text-white'
          )}
        >
          {item.icon}
          {item.active && (
            <span
              aria-hidden="true"
              className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-[oklch(0.70_0.19_260)]"
            />
          )}
        </button>
      ))}
    </nav>
  );
}
```

---

## 4. Implementación de Referencia en Android (`SpatialBottomSheet` Gestual)

En Jetpack Compose, el `SpatialBottomSheet` integra detección de gestos verticales (`draggable`), resistencia elástica (*rubber-banding*) cuando se supera el límite superior y físicas de resorte `spatial` con conservación de velocidad de lanzamiento (`velocity`):

```kotlin
package com.sdk.designsystem.ui.navigation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.sdk.designsystem.spatial.ElevationLevel
import com.sdk.designsystem.spatial.SpatialSurface
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@Composable
fun SpatialBottomSheet(
    isOpen: Boolean,
    onDismiss: () -> Unit,
    peekFraction: Float = 0.55f,
    content: @Composable () -> Unit
) {
    val density = LocalDensity.current
    val screenHeightPx = with(density) { LocalConfiguration.current.screenHeightDp.dp.toPx() }
    val peekOffsetPx = screenHeightPx * (1f - peekFraction)

    val offsetY = remember { Animatable(screenHeightPx) }
    val scope = rememberCoroutineScope()

    val sheetSpring = remember {
        SpringSpec<Float>(dampingRatio = 0.92f, stiffness = 300f)
    }

    LaunchedEffect(isOpen) {
        if (isOpen) {
            offsetY.animateTo(peekOffsetPx, sheetSpring)
        } else {
            offsetY.animateTo(screenHeightPx, sheetSpring)
        }
    }

    if (!isOpen && offsetY.value >= screenHeightPx - 2f) return

    Box(modifier = Modifier.fillMaxSize()) {
        // Backdrop con opacidad proporcional a la altura del sheet
        val progress = (1f - (offsetY.value / screenHeightPx)).coerceIn(0f, 1f)
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.58f * progress))
        )

        SpatialSurface(
            modifier = Modifier
                .fillMaxSize()
                .offset { IntOffset(0, offsetY.value.roundToInt()) }
                .draggable(
                    orientation = Orientation.Vertical,
                    state = rememberDraggableState { delta ->
                        scope.launch {
                            val rawNext = offsetY.value + delta
                            // Rubber-banding logarítmico al arrastrar por encima del tope (48dp)
                            val minTopPx = with(density) { 48.dp.toPx() }
                            val damped = if (rawNext < minTopPx) {
                                minTopPx - (minTopPx - rawNext) * 0.28f
                            } else {
                                rawNext
                            }
                            offsetY.snapTo(damped)
                        }
                    },
                    onDragStopped = { velocity ->
                        scope.launch {
                            when {
                                // Lanzamiento rápido hacia abajo o arrastre pasado el 75% -> cerrar
                                velocity > 1200f || offsetY.value > screenHeightPx * 0.75f -> {
                                    offsetY.animateTo(screenHeightPx, sheetSpring, initialVelocity = velocity)
                                    onDismiss()
                                }
                                // Lanzamiento hacia arriba -> expandir completo
                                velocity < -900f || offsetY.value < peekOffsetPx * 0.5f -> {
                                    val expandedTop = with(density) { 48.dp.toPx() }
                                    offsetY.animateTo(expandedTop, sheetSpring, initialVelocity = velocity)
                                }
                                // Retorno al anclaje peek conservando velocidad
                                else -> {
                                    offsetY.animateTo(peekOffsetPx, sheetSpring, initialVelocity = velocity)
                                }
                            }
                        }
                    }
                ),
            elevation = ElevationLevel.Overlay,
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Tirador físico (Drag Handle)
                Box(
                    modifier = Modifier
                        .padding(bottom = 16.dp)
                        .width(36.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.24f))
                )
                content()
            }
        }
    }
}
```

---

## 5. Reglas de Jerarquía y Evitación de Colisiones Flotantes

1. **Exclusión Mutua en Bordes**: Nunca deben mostrarse simultáneamente un `FloatingDock` y un `SpatialBottomSheet` abierto en el mismo viewport; al abrirse un sheet ($Z_4$), el dock ($Z_3$) se desplaza suavemente hacia abajo (`translateY(120%)`) para evitar ruido visual en la zona inferior.
2. **Zona Segura (*Safe Area Insets*)**: Tanto en Web (`env(safe-area-inset-bottom)`) como en Android (`WindowInsets.navigationBars` y `WindowInsets.statusBars`), los contenedores flotantes suman dinámicamente los márgenes del sistema operativo para no solaparse con la barra de gestos ni con la isla dinámica/cámara frontal.