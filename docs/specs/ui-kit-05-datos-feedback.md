# UI Kit — Parte 5: Visualización de Datos, Estados de Carga y Feedback Espacial

## 1. Filosofía Visual para Datos y Retroalimentación

En aplicaciones de grado profesional, las tablas, métricas en tiempo real y notificaciones suelen convertirse en la principal fuente de fatiga visual y saltos de diseño (*layout shifts*). El SDK gobierna toda la visualización de datos y retroalimentación mediante cuatro principios:

1. **Jerarquía por Alineación y Luminancia, no por Rejillas Pesadas**: Las tablas eliminan las líneas verticales entre columnas. La separación horizontal se logra mediante filas con saltos sutiles de luminancia en *hover* (`oklch(1 0 0 / 0.03)`) y divisores horizontales ultra-finos de $1\text{px}$ al $5\%$ de opacidad, manteniendo la atención exclusivamente en los datos.
2. **Estabilidad Métrica Absoluta (`tabular-nums`)**: Toda columna numérica, moneda, latencia o porcentaje se alinea a la derecha y utiliza `font.mono` (*JetBrains Mono*) con cifras tabulares, garantizando que las actualizaciones en tiempo real nunca provoquen oscilaciones horizontales.
3. **Barrido de Luz Físico en Estados de Carga (*Specular Shimmer*)**: Los *skeletons* replican exactamente la geometría y el radio concéntrico del componente final (`CLS = 0`), animados mediante un haz de luz diagonal de baja frecuencia que atraviesa la superficie en $1.8\text{ s}$ sin parpadeos agresivos.
4. **Apilamiento Espacial de Notificaciones (*Spatial Toast Stack*)**: Las notificaciones emergentes habitan en el plano superior $Z_5$ (`surface.top`), apilándose en perspectiva tridimensional (escala decreciente $1.0 \rightarrow 0.94 \rightarrow 0.88$ y desplazamiento vertical) que se despliega en abanico con física `fluid` cuando el usuario posa el cursor o toca la pila.

---

## 2. Catálogo de Componentes de Datos y Feedback

### 2.1 Tabla de Datos de Alta Densidad (`SpatialDataTable`)
* **Contenedor**: Superficie `surface.raised` ($Z_2$) con `radius.lg` ($16\text{px}$) y cabecera pegajosa (`sticky top-0`) sobre material translúcido `surface.floating` ($Z_3$, blur $12\text{px}$) para que las filas se deslicen suavemente por debajo al hacer scroll.
* **Cabeceras Ordenables**: Etiquetas en `type.overline` (`text.secondary`) acompañadas de un indicador direccional que rota $180^\circ$ mediante resorte `snappy` al alternar entre orden ascendente y descendente.
* **Selección Múltiple y Barra de Acción Flotante**: Al seleccionar una o más filas mediante `SpatialCheckbox`, emerge desde la parte inferior una cápsula `surface.top` ($Z_5$) con el contador tabular de ítems seleccionados y las acciones masivas disponibles.

### 2.2 Skeletons con Barrido Especular (`SpatialSkeleton`)
* **Superficie Base**: `surface.sunken` ($Z_1$) con luminosidad base `oklch(0.16 0.010 260)` en oscuro y `oklch(0.92 0.005 255)` en claro.
* **Haz de Luz**: Gradiente lineal inclinado a $105^\circ$ con pico de luminancia $\Delta L = +0.045$, animado exclusivamente mediante `transform: translateX(...)` sobre una pseudo-capa acelerada por GPU (cero repintados de estilo).

### 2.3 Pila de Notificaciones Tridimensional (`SpatialToastStack`)
* **Anclaje**: Esquina inferior derecha en escritorio (`bottom-4 right-4`) y margen superior seguro en móvil (`top-safe-area`), evitando solaparse con el `FloatingDock`.
* **Comportamiento Colapsado vs. Expandido**:
  * **Colapsado**: Muestra hasta 3 notificaciones superpuestas en el eje $Z$. Las tarjetas posteriores reducen su escala en $6\%$ por nivel y se desplazan $10\text{px}$ verticalmente, conservando visible su bisel especular superior.
  * **Expandido (`hover` / toque)**: Todas las notificaciones se separan con un canal uniforme de $10\text{px}$ mediante resorte `fluid`, revelando el texto completo y acciones secundarias (ej. *Deshacer*).
  * **Descarte Gestual**: Soporta arrastre horizontal (*swipe-to-dismiss*) con umbral de velocidad ($v_x > 650\text{px/s}$) o desplazamiento ($> 40\%$ del ancho).

### 2.4 Estados Vacíos Arquitectónicos (`SpatialEmptyState`)
* **Composición**: Contenedor centrado dentro de una superficie `surface.sunken` ($Z_1$) con borde discontinuo sutil (`1px dashed oklch(1 0 0 / 0.10)`), un emblema iconográfico de $48\text{px}$ enmarcado en una celda `surface.raised` con bisel especular, título en `type.h2`, descripción concisa en `type.body` (`max-width: 38ch`) y una única acción primaria (`SpatialButton`).

---

## 3. Implementación de Referencia en Web (`SpatialToastStack` & `SpatialSkeleton`)

```tsx
import React, { useState } from 'react';
import { cn } from '../utils/cn';

export interface ToastItem {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

const TONE_ACCENT: Record<NonNullable<ToastItem['tone']>, string> = {
  neutral: 'bg-[oklch(0.65_0.16_260)]',
  success: 'bg-[oklch(0.72_0.17_155)]',
  warning: 'bg-[oklch(0.78_0.16_75)]',
  danger: 'bg-[oklch(0.64_0.20_25)]',
};

export function SpatialToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ReadonlyArray<ToastItem>;
  onDismiss: (id: string) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const visibleToasts = toasts.slice(0, 4);

  if (visibleToasts.length === 0) return null;

  return (
    <section
      aria-live="polite"
      aria-label="Notificaciones del sistema"
      onMouseEnter={() => setIsExpanded(true)}
      onMouseLeave={() => setIsExpanded(false)}
      className="fixed bottom-4 right-4 z-50 flex flex-col items-end w-full max-w-[380px] pointer-events-none"
    >
      <div className="relative w-full pointer-events-auto">
        {visibleToasts.map((toast, index) => {
          // Índice 0 es la notificación más reciente (en primer plano)
          const scale = isExpanded ? 1 : Math.max(0.84, 1 - index * 0.06);
          const translateY = isExpanded ? -(index * 84) : -(index * 12);
          const opacity = isExpanded ? 1 : Math.max(0.4, 1 - index * 0.22);

          return (
            <div
              key={toast.id}
              role="status"
              style={{
                zIndex: 50 - index,
                opacity,
                transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                transition:
                  'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
              }}
              className={cn(
                'absolute bottom-0 right-0 w-full rounded-2xl p-4 origin-bottom will-change-transform',
                'sdk-surface-overlay sdk-material-grain'
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                    TONE_ACCENT[toast.tone ?? 'neutral']
                  )}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-white truncate">
                    {toast.title}
                  </p>
                  {toast.description && (
                    <p className="mt-0.5 text-[12px] text-zinc-400 line-clamp-2">
                      {toast.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {toast.actionLabel && (
                    <button
                      type="button"
                      onClick={toast.onAction}
                      className="rounded-md px-2 py-1 text-[12px] font-medium text-[oklch(0.74_0.16_260)] hover:bg-white/[0.06] transition-colors"
                    >
                      {toast.actionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Cerrar notificación"
                    onClick={() => onDismiss(toast.id)}
                    className="rounded-md p-1 text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SpatialSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative overflow-hidden rounded-lg bg-[oklch(0.16_0.010_260)]',
        'before:absolute before:inset-0 before:-translate-x-full before:animate-[sdk-shimmer_1.8s_infinite]',
        'before:bg-gradient-to-r before:from-transparent before:via-white/[0.05] before:to-transparent',
        className
      )}
    />
  );
}
```

---

## 4. Implementación de Referencia en Android (`SpatialSkeleton` & `SpatialMetricCard`)

En Jetpack Compose, el efecto de barrido especular se dibuja directamente en fase de `Draw` usando un `InfiniteTransition` leído dentro de `drawWithCache`, evitando recomposiciones continuas durante la carga:

```kotlin
package com.sdk.designsystem.ui.feedback

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp

@Composable
fun SpatialSkeleton(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(8.dp)
) {
    val transition = rememberInfiniteTransition(label = "SpatialShimmer")
    val progress by transition.animateFloat(
        initialValue = -1f,
        targetValue = 2f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1800, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "ShimmerOffset"
    )

    Box(
        modifier = modifier
            .clip(shape)
            .background(Color(0xFF181A22))
            .drawWithContent {
                drawContent()
                val width = size.width
                val startX = width * progress
                val shimmerBrush = Brush.linearGradient(
                    colors = listOf(
                        Color.Transparent,
                        Color.White.copy(alpha = 0.055f),
                        Color.Transparent
                    ),
                    start = Offset(startX, 0f),
                    end = Offset(startX + width * 0.65f, size.height * 0.25f)
                )
                drawRect(brush = shimmerBrush)
            }
    )
}
```

---

## 5. Reglas de Higiene Visual en Datos y Feedback

1. **Silencio Visual en Reposo**: Los indicadores de estado (`SpatialBadge` o puntos de telemetría) solo deben pulsar (`animate-pulse`) cuando representan un proceso activo en curso (ej. *Sincronizando*, *En vivo*); los estados nominales o completados permanecen estáticos para no distraer la visión periférica.
2. **Duración Calibrada de Notificaciones**: Las notificaciones informativas se auto-descartan a los $4,500\text{ ms}$ (pausando el temporizador mientras el usuario mantiene el puntero o el foco encima), mientras que las notificaciones de error (`tone = "danger"`) o con acción (`Deshacer`) requieren descarte explícito del usuario.
3. **Paridad de Dimensiones entre Skeleton y Dato Real**: Todo `SpatialSkeleton` debe declarar explícitamente la misma altura de línea o contenedor que el dato que sustituye, garantizando `CLS = 0` al completarse la carga asíncrona.