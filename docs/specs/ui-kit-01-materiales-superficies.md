# UI Kit — Parte 1: Materiales Físicos, Iluminación Espacial y Superficies

## 1. Filosofía Visual: Iluminación Física frente a Sombras Planas

Las interfaces digitales tradicionales simulan profundidad apilando sombras negras difusas (`box-shadow` genérico) y dibujando bordes sólidos alrededor de cada caja. En pantallas de alta densidad y paneles OLED modernos, ese enfoque produce ruido visual y una apariencia plana.

Este sistema visual modela la interfaz como una **escena arquitectónica tridimensional iluminada por una fuente de luz cenital-frontal** ubicada en $\vec{L} = (0, -1, 1.5)$:

1. **Separación por Luminancia Perceptual (OKLCH)**: Las jerarquías entre contenedores no se construyen con líneas divisorias, sino mediante saltos calibrados en el canal de luminosidad ($L$) del espacio perceptual OKLCH.
2. **Bisel Especular (*Specular Rim*)**: Toda superficie que emerge del lienzo captura luz en su arista superior ($1\text{px}$ de grosor), creando un contorno nítido y elegante sin necesidad de rodear toda la tarjeta con bordes pesados.
3. **Oclusión Ambiental en Dos Etapas**: Cada elevación proyecta una sombra de contacto corta y densa (que ancla el objeto en el espacio) combinada con una sombra atmosférica amplia y suave (que comunica altura en el eje $Z$).
4. **Cristal Esmerilado con Textura Táctil (*Calibrated Frosted Glass*)**: Las superficies flotantes combinan desenfoque de fondo (*backdrop blur*), saturación cromática controlada y una capa imperceptible de grano estocástico ($1.5\%$ de opacidad) que elimina las bandas de gradiente (*color banding*) y aporta tactilidad física.

---

## 2. Escala de Elevación Espacial ($Z_0 \dots Z_5$)

El sistema define **6 planos de profundidad inmutables**. Ningún componente puede declarar elevaciones arbitrarias fuera de esta escala:

| Nivel | Token Semántico | Altura ($Z$) | Función Arquitectónica | Tratamiento de Luz y Borde |
| :--- | :--- | :--- | :--- | :--- |
| **$Z_0$** | `surface.canvas` | $0\text{dp} / 0\text{px}$ | Lienzo base de la aplicación y fondo global. | Sin sombra ni bisel; absorbe la luz ambiental. |
| **$Z_1$** | `surface.sunken` | $-2\text{dp} / -2\text{px}$ | Cavidades: pistas de *tabs*, campos de texto, áreas de arrastre. | Oclusión interna superior ($1\text{px}$ oscura) + micro-reflejo en el labio inferior. |
| **$Z_2$** | `surface.raised` | $2\text{dp} / 2\text{px}$ | Tarjetas de contenido, celdas Bento, contenedores agrupados. | Bisel especular superior ($L + 0.07$) y sombra de contacto corta. |
| **$Z_3$** | `surface.floating` | $8\text{dp} / 8\text{px}$ | *Popovers*, menús desplegables, barras de herramientas flotantes. | Material translúcido (`blur 16px`), bisel perimetral superior y oclusión media. |
| **$Z_4$** | `surface.overlay` | $16\text{dp} / 16\text{px}$ | Diálogos modales, *drawers* laterales, *bottom sheets*. | Material translúcido denso (`blur 32px`), doble sombra de profundidad y velo de aislamiento. |
| **$Z_5$** | `surface.top` | $24\text{dp} / 24\text{px}$ | Paletas de comandos (`Cmd+K`), notificaciones *toast* críticas, *tooltips*. | Iluminación especular dinámica reactiva al puntero/tacto y máxima oclusión. |

---

## 3. Paleta de Superficies y Materiales en OKLCH (Modo Oscuro y Modo Claro)

Para preservar el contraste perceptual exacto al alternar entre temas, los valores de luminosidad ($L$) y croma ($C$) están calibrados para evitar el deslumbramiento en modo claro y el aplastamiento de negros (*black crush*) en pantallas OLED en modo oscuro.

### 3.1 Modo Oscuro (*Obsidian Slate — Matiz Base* $H = 260^\circ$)

* **`surface.canvas` ($Z_0$)**: `oklch(0.135 0.010 260)` — Base profunda neutra-fría que evita el negro puro `#000000` para reducir la estela de píxeles en OLED.
* **`surface.sunken` ($Z_1$)**: `oklch(0.105 0.008 260)` — Hundimiento perceptual de $-0.030$ en luminosidad.
* **`surface.raised` ($Z_2$)**: `oklch(0.175 0.012 260)` — Salto de $+0.040$ respecto al lienzo; contraste suficiente para prescindir de bordes laterales.
* **`surface.floating` ($Z_3$)**: `oklch(0.215 0.015 260 / 0.82)` — Translucidez calibrada al $82\%$.
* **`surface.overlay` ($Z_4$)**: `oklch(0.245 0.016 260 / 0.88)` — Mayor opacidad para garantizar legibilidad de formularios y textos largos sobre fondos complejos.
* **`surface.top` ($Z_5$)**: `oklch(0.280 0.018 260 / 0.92)` — Máxima separación jerárquica.

### 3.2 Modo Claro (*Alabaster Daylight — Matiz Base* $H = 255^\circ$)

En modo claro, la luz ambiental es intensa, por lo que las superficies elevadas se vuelven **más luminosas** que el lienzo base, mientras que las cavidades se oscurecen ligeramente:

* **`surface.canvas` ($Z_0$)**: `oklch(0.965 0.004 255)` — Gris alabastro cálido-neutro sin fatiga ocular.
* **`surface.sunken` ($Z_1$)**: `oklch(0.935 0.006 255)` — Cavidad sutil para inputs y contenedores de pestañas.
* **`surface.raised` ($Z_2$)**: `oklch(0.992 0.002 255)` — Blanco puro elevado con bisel inferior de oclusión suave.
* **`surface.floating` ($Z_3$)**: `oklch(0.995 0.002 255 / 0.84)` — Cristal claro con desenfoque de $16\text{px}$.
* **`surface.overlay` ($Z_4$)**: `oklch(0.998 0.001 255 / 0.92)` — Superficie modal limpia.
* **`surface.top` ($Z_5$)**: `oklch(1.000 0.000 0 / 0.96)` — Nivel máximo de prioridad visual.

---

## 4. Anatomía de la Luz Reactiva y Textura Micro-Granulada

### 4.1 Iluminación Dinámica por Proximidad (*Proximity Specular Glow*)
En superficies interactivas (`raised`, `floating`, `top`), la posición del cursor $\vec{P} = (x, y)$ o el punto de contacto táctil proyecta un halo radial suave con atenuación gaussiana:

$$I(r) = I_{\max} \cdot \exp\left(-\frac{r^2}{2\sigma^2}\right)$$

* **Radio de dispersión ($\sigma$)**: $240\text{px}$ en tarjetas medianas y $140\text{px}$ en botones o controles compactos.
* **Intensidad máxima ($I_{\max}$)**: $\alpha = 0.09$ en modo oscuro y $\alpha = 0.45$ (brillo blanco especular) en modo claro.
* **Regla de Sobriedad**: El brillo nunca debe alterar el color del texto ni reducir el contraste por debajo de $4.5:1$ (WCAG AA). Se renderiza siempre por debajo del contenido textual y por encima del fondo base.

### 4.2 Capa de Micro-Ruido (*Stochastic Grain Overlay*)
Para dotar a las superficies translúcidas ($Z_3, Z_4, Z_5$) de una calidad material orgánica, se superpone un patrón SVG fractal monocromático repetible de $128 \times 128\text{px}$ con modo de fusión `overlay` y opacidad fija de `0.018` ($1.8\%$).

---

## 5. Especificación de Implementación Visual (Web & Android)

### 5.1 Receta CSS / Tailwind v4 (`materials.css`)

```css
@layer utilities {
  /* Textura micro-granulada estocástica sin peticiones de red externas (Data URI) */
  .sdk-material-grain {
    background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 128 128' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.022'/%3E%3C/svg%3E");
    background-repeat: repeat;
    background-size: 128px 128px;
  }

  /* Material Z1: Cavidad Hundida (Sunken) */
  .sdk-surface-sunken {
    background-color: var(--color-surface-sunken);
    box-shadow:
      inset 0 1px 2px 0 oklch(0 0 0 / 0.28),
      0 1px 0 0 oklch(1 0 0 / 0.05);
  }

  /* Material Z2: Superficie Elevada (Raised) con bisel cenital */
  .sdk-surface-raised {
    background-color: var(--color-surface-raised);
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.08),
      0 1px 2px 0 oklch(0 0 0 / 0.24),
      0 4px 12px -2px oklch(0 0 0 / 0.18);
  }

  /* Material Z3: Cristal Flotante (Floating) */
  .sdk-surface-floating {
    background-color: var(--color-surface-floating);
    backdrop-filter: blur(16px) saturate(140%);
    -webkit-backdrop-filter: blur(16px) saturate(140%);
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.14),
      inset 0 0 0 1px oklch(1 0 0 / 0.06),
      0 12px 32px -4px oklch(0 0 0 / 0.36),
      0 4px 8px -2px oklch(0 0 0 / 0.22);
  }

  /* Material Z4: Capa Modal (Overlay) */
  .sdk-surface-overlay {
    background-color: var(--color-surface-overlay);
    backdrop-filter: blur(32px) saturate(150%);
    -webkit-backdrop-filter: blur(32px) saturate(150%);
    box-shadow:
      inset 0 1px 0 0 oklch(1 0 0 / 0.18),
      inset 0 0 0 1px oklch(1 0 0 / 0.08),
      0 24px 56px -12px oklch(0 0 0 / 0.55),
      0 8px 20px -4px oklch(0 0 0 / 0.32);
  }
}
```

### 5.2 Receta Skia / Jetpack Compose (`MaterialShaders.kt`)

En Android (Compose 1.13+), combinamos el **Progressive Blur** nativo con un shader de bisel especular dibujado en `drawWithCache` para mantener la simetría exacta con CSS:

```kotlin
package com.sdk.designsystem.ui.materials

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Aplica el bisel especular cenital y el anillo perimetral de luz física
 * directamente en la fase de dibujo de Skia sin nodos adicionales.
 */
fun Modifier.sdkSpecularBevel(
    cornerRadius: Dp = 12.dp,
    topHighlightAlpha: Float = 0.14f,
    perimeterAlpha: Float = 0.06f
): Modifier = this.drawWithCache {
    val radiusPx = cornerRadius.toPx()
    val strokePx = 1.dp.toPx()

    // Gradiente vertical rápido que concentra la luz en el borde superior (primeros 24dp)
    val rimBrush = Brush.verticalGradient(
        0.0f to Color.White.copy(alpha = topHighlightAlpha),
        0.15f to Color.White.copy(alpha = perimeterAlpha),
        1.0f to Color.White.copy(alpha = perimeterAlpha * 0.4f),
        startY = 0f,
        endY = size.height
    )

    onDrawWithContent {
        drawContent()
        drawRoundRect(
            brush = rimBrush,
            topLeft = Offset(strokePx * 0.5f, strokePx * 0.5f),
            size = androidx.compose.ui.geometry.Size(
                width = size.width - strokePx,
                height = size.height - strokePx
            ),
            cornerRadius = CornerRadius(radiusPx, radiusPx),
            style = Stroke(width = strokePx)
        )
    }
}
```

---

## 6. Reglas de Composición Visual (Do's & Don'ts)

* **Hacer (Do)**: Apilar niveles de forma ascendente lógica ($Z_0 \rightarrow Z_2 \rightarrow Z_3$). Por ejemplo, un botón interactivo dentro de una tarjeta `surface.raised` ($Z_2$) debe usar un relleno sutil de luminancia superior o un bisel especular propio sin proyectar una sombra de nivel $Z_4$.
* **Evitar (Don't)**: Colocar una superficie `surface.sunken` ($Z_1$) directamente flotando sobre el lienzo sin un contenedor `surface.raised` ($Z_2$) que la enmarque, excepto en barras de herramientas o contenedores de navegación explícitos.
* **Evitar (Don't)**: Aplicar desenfoque de fondo (`backdrop-blur`) en más de **3 capas simultáneas** apiladas en pantalla, ya que multiplica las pasadas de muestreo en GPU móvil y compromete el presupuesto de $8.33\text{ ms}$ a $120\text{ Hz}$.