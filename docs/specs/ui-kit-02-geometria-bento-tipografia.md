# UI Kit — Parte 2: Geometría Concéntrica, Retículas Bento, Tipografía y Densidad

## 1. Geometría Concéntrica: La Ley de los Radios Anidados

Uno de los errores visuales más frecuentes al diseñar tarjetas, modales y contenedores anidados es asignar el mismo `border-radius` al contenedor padre y al elemento hijo (por ejemplo, `rounded-xl` en la tarjeta y `rounded-xl` en el botón o imagen interior). Esto provoca un engrosamiento óptico irregular en las esquinas donde las curvas no comparten el mismo centro geométrico.

El SDK impone la **Ley de Curvatura Concéntrica**:

$$
R_{\text{externo}} = R_{\text{interno}} + P_{\text{padding}}
$$

Cuando se cumple esta ecuación, el arco exterior y el interior son estrictamente paralelos en cada punto de la esquina, manteniendo un grosor visual uniforme.

### 1.1 Escala de Radios Calibrados (Sincronizados con el Espaciado Base de $4\text{px} / 4\text{dp}$)

| Nivel | Token | Valor Base | Uso Arquitectónico y Regla de Anidamiento |
| :--- | :--- | :--- | :--- |
| **Micro** | `radius.xs` | $4\text{px} / 4\text{dp}$ | *Badges* compactos, teclas (`<kbd>`), barras de progreso, *checkboxes*. |
| **Control** | `radius.sm` | $8\text{px} / 8\text{dp}$ | Botones estándar, *inputs*, ítems de menú, píldora interna de `Tabs`. |
| **Contenedor** | `radius.md` | $12\text{px} / 12\text{dp}$ | Pista externa de `Tabs` ($8\text{px} + 4\text{px}$ padding), tarjetas compactas, *popovers*. |
| **Tarjeta Bento** | `radius.lg` | $16\text{px} / 16\text{dp}$ | Celdas principales de retículas Bento ($8\text{px}$ control interno $+ 8\text{px}$ padding). |
| **Panel / Modal** | `radius.xl` | $24\text{px} / 24\text{dp}$ | Diálogos modales y *sheets* ($8\text{px}$ botón interno $+ 16\text{px}$ padding modal). |
| **Cápsula** | `radius.full` | $9999\text{px}$ | Avatares, indicadores de estado vivo, *switches* y botones píldora. |

## 2. Sistema de Retículas Bento Modulares (*Bento Grid Architecture*)

Las pantallas de dashboard, paneles de control y exhibición se estructuran mediante **Retículas Bento**: cuadrículas asimétricas de celdas `surface.raised` ($Z_2$) sobre un lienzo `surface.canvas` ($Z_0$) separadas por canales uniformes (*gutters*) que revelan el plano base.

### 2.1 Anatomía y Proporciones de Celdas

* **Módulo Base (1x1)**: Unidad mínima interactiva (KPI numérico, estado de sistema, interruptor rápido). Relación de aspecto sugerida $1:1$ o $4:3$.
* **Módulo Horizontal (2x1)**: Gráficos de tendencia temporal (*sparklines*), barras de progreso de objetivos o controles multimedia.
* **Módulo Vertical (1x2)**: Listas de actividad reciente, registros de eventos en tiempo real o selectores de perfil.
* **Módulo Hero (2x2)**: Visualización principal, mapa espacial o canvas interactivo central.

### 2.2 Implementación Responsiva en Web (Tailwind CSS v4)

```css
@layer components {
  .sdk-bento-grid {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: var(--sdk-grid-gap, 1rem); /* 16px en comfortable */
    grid-auto-flow: dense;
  }

  @media (min-width: 640px) {
    .sdk-bento-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1024px) {
    .sdk-bento-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  /* Clases semánticas de expansión de celdas */
  .sdk-bento-2x1 { grid-column: span 2 / span 2; }
  .sdk-bento-1x2 { grid-row: span 2 / span 2; }
  .sdk-bento-2x2 { grid-column: span 2 / span 2; grid-row: span 2 / span 2; }
}
```

### 2.3 Implementación Adaptativa en Android (Jetpack Compose 1.13+)

Aprovechando los layouts nativos de **Grid / Flow** de Compose 1.13 y `WindowSizeClass`:

```kotlin
package com.sdk.designsystem.ui.layout

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

enum class BentoSpan(val columns: Int) {
    Single(1),
    Wide(2),
    Full(4)
}

@Composable
fun BentoRow(
    modifier: Modifier = Modifier,
    gap: Dp = 12.dp,
    content: @Composable () -> Unit
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(gap)
    ) {
        content()
    }
}
```

## 3. Arquitectura Tipográfica Dual y Métricas Perceptuales

El sistema combina **dos familias tipográficas complementarias** para separar la narrativa humana de los datos técnicos y métricas en tiempo real:

1. **Familia Primaria (`font.sans` — *Plus Jakarta Sans* / *Inter Variable*)**: Geometría humanista de apertura amplia (*open apertures*) que maximiza la legibilidad en tamaños pequeños ($12\text{px}–14\text{px}$) y mantiene autoridad editorial en titulares con *tracking* ligeramente negativo.
2. **Familia Técnica (`font.mono` — *JetBrains Mono*)**: Usada exclusivamente para contadores, telemetría, marcas de tiempo, atajos de teclado (`Cmd+K`), códigos de estado y valores numéricos dinámicos.

### 3.1 Escala Tipográfica Calibrada

| Token | Tamaño (`rem` / `sp`) | Altura de Línea | Tracking (`letter-spacing`) | Peso | Uso y Reglas |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`type.display`** | $2.25\text{rem}$ ($36\text{sp}$) | $1.12$ ($40\text{px}$) | $-0.030\text{em}$ | `700` | Titulares de vista principal y métricas KPI destacadas. |
| **`type.h1`** | $1.50\text{rem}$ ($24\text{sp}$) | $1.20$ ($28\text{px}$) | $-0.022\text{em}$ | `600` | Encabezados de sección y títulos de modales (`SpatialDialog`). |
| **`type.h2`** | $1.125\text{rem}$ ($18\text{sp}$) | $1.30$ ($24\text{px}$) | $-0.015\text{em}$ | `600` | Títulos de tarjetas Bento y grupos de configuración. |
| **`type.body`** | $0.875\text{rem}$ ($14\text{sp}$) | $1.45$ ($20\text{px}$) | $-0.005\text{em}$ | `400` | Texto principal de interfaz, descripciones y celdas de tabla. |
| **`type.label`** | $0.8125\text{rem}$ ($13\text{sp}$) | $1.25$ ($16\text{px}$) | $0.000\text{em}$ | `500` | Etiquetas de botones, pestañas (`Tabs`) y campos de formulario. |
| **`type.caption`** | $0.75\text{rem}$ ($12\text{sp}$) | $1.35$ ($16\text{px}$) | $+0.010\text{em}$ | `400` | Metadatos secundarios, textos de ayuda y marcas temporales. |
| **`type.overline`** | $0.6875\text{rem}$ ($11\text{sp}$) | $1.20$ ($14\text{px}$) | $+0.060\text{em}$ | `600` | Categorías en mayúsculas (`UPPERCASE`) sobre títulos de tarjeta. |
| **`type.metric`** | $1.75\text{rem}$ ($28\text{sp}$) | $1.10$ ($32\text{px}$) | $-0.020\text{em}$ | `600` | Cifras en tiempo real con `font-variant-numeric: tabular-nums`. |

### 3.2 Regla de Cifras Tabulares (`tabular-nums`) y Prevención de Jitter

Todo valor numérico que pueda actualizarse dinámicamente (porcentajes, latencias en milisegundos, precios, contadores de notificaciones) **debe** renderizarse con anchura de glifo constante (`font-variant-numeric: tabular-nums` en CSS; `fontFeatureSettings = "tnum"` en Jetpack Compose). Esto impide que el ancho del texto oscile horizontalmente cuando un dígito cambia de `1` a `8`, evitando vibraciones visuales en la interfaz.

## 4. Perfiles de Densidad Adaptativa (`DensityMode`)

El SDK soporta tres modos de densidad globales inyectables a nivel de raíz o por subárbol (`<SdkDensityProvider mode="compact">`), ajustando simultáneamente el espaciado interno, la altura de controles y el canal de retícula sin alterar las proporciones geométricas:

| Parámetro | `compact` (Herramientas Pro / IDEs) | `comfortable` (Por defecto / SaaS) | `spacious` (Móvil Táctil / Exhibición) |
| :--- | :--- | :--- | :--- |
| **Altura de Control (`button`, `input`)** | $30\text{px} / 32\text{dp}$ | $36\text{px} / 40\text{dp}$ | $44\text{px} / 48\text{dp}$ *(Target táctil WCAG)* |
| **Padding de Tarjeta Bento** | $12\text{px} / 12\text{dp}$ | $16\text{px} / 16\text{dp}$ | $24\text{px} / 24\text{dp}$ |
| **Canal de Retícula (`grid-gap`)** | $8\text{px} / 8\text{dp}$ | $16\text{px} / 16\text{dp}$ | $20\text{px} / 20\text{dp}$ |
| **Espaciado entre Ítems de Lista** | $2\text{px} / 2\text{dp}$ | $4\text{px} / 4\text{dp}$ | $8\text{px} / 8\text{dp}$ |
| **Radio Externo Bento Calculado** | $20\text{px}$ ($8 + 12$) | $24\text{px}$ ($8 + 16$) | $32\text{px}$ ($8 + 24$) |

### 4.1 Implementación del Sistema Tipográfico y Densidad (Web & Android)

#### Web (Tailwind CSS v4 `@theme` + Data Attributes)
```css
@theme {
  --font-sans: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
}

[data-density="compact"] {
  --sdk-control-height: 1.875rem; /* 30px */
  --sdk-card-padding: 0.75rem;    /* 12px */
  --sdk-grid-gap: 0.5rem;         /* 8px */
  --sdk-radius-outer: 1.25rem;    /* 20px = 8px + 12px */
}

[data-density="comfortable"], :root {
  --sdk-control-height: 2.25rem;  /* 36px */
  --sdk-card-padding: 1rem;       /* 16px */
  --sdk-grid-gap: 1rem;           /* 16px */
  --sdk-radius-outer: 1.5rem;     /* 24px = 8px + 16px */
}

[data-density="spacious"] {
  --sdk-control-height: 2.75rem;  /* 44px */
  --sdk-card-padding: 1.5rem;     /* 24px */
  --sdk-grid-gap: 1.25rem;        /* 20px */
  --sdk-radius-outer: 2rem;       /* 32px = 8px + 24px */
}

.sdk-tabular-metric {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
```

#### Android (Jetpack Compose `CompositionLocal` de Densidad y Tipografía)
```kotlin
package com.sdk.designsystem.ui.typography

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class DensityMode { Compact, Comfortable, Spacious }

@Immutable
data class SdkDensityMetrics(
    val controlHeight: Dp,
    val cardPadding: Dp,
    val gridGap: Dp,
    val innerRadius: Dp = 8.dp
) {
    /** Aplica automáticamente la Ley de Curvatura Concéntrica: R_ext = R_int + Padding */
    val outerCardRadius: Dp get() = innerRadius + cardPadding
}

fun resolveDensityMetrics(mode: DensityMode): SdkDensityMetrics = when (mode) {
    DensityMode.Compact -> SdkDensityMetrics(controlHeight = 32.dp, cardPadding = 12.dp, gridGap = 8.dp)
    DensityMode.Comfortable -> SdkDensityMetrics(controlHeight = 40.dp, cardPadding = 16.dp, gridGap = 16.dp)
    DensityMode.Spacious -> SdkDensityMetrics(controlHeight = 48.dp, cardPadding = 24.dp, gridGap = 20.dp)
}

val LocalSdkDensity = staticCompositionLocalOf { resolveDensityMetrics(DensityMode.Comfortable) }

val SdkMetricTextStyle = TextStyle(
    fontSize = 28.sp,
    lineHeight = 32.sp,
    fontWeight = FontWeight.SemiBold,
    letterSpacing = (-0.5).sp,
    fontFeatureSettings = "tnum" // Garantiza cifras tabulares sin vibración horizontal
)
```

## 5. Jerarquía de Contraste Textual en OKLCH

Para garantizar legibilidad óptima sin recurrir a colores arbitrarios, el texto se estructura en **4 niveles de luminosidad relativa** calibrados sobre las superficies $Z_0 \dots Z_4$:

1. **`text.primary`**: `oklch(0.96 0.005 260)` (Oscuro) / `oklch(0.16 0.010 255)` (Claro) — Contraste $\ge 13.5:1$ (WCAG AAA). Títulos, valores activos y texto principal.
2. **`text.secondary`**: `oklch(0.74 0.010 260)` (Oscuro) / `oklch(0.42 0.012 255)` (Claro) — Contraste $\ge 6.8:1$ (WCAG AA+). Descripciones, subtítulos y etiquetas inactivas.
3. **`text.tertiary`**: `oklch(0.55 0.010 260)` (Oscuro) / `oklch(0.56 0.010 255)` (Claro) — Contraste $\ge 4.5:1$ (WCAG AA). *Placeholders*, marcas de tiempo y pistas de teclado.
4. **`text.disabled`**: `oklch(0.40 0.006 260)` (Oscuro) / `oklch(0.70 0.006 255)` (Claro) — Reservado exclusivamente para controles inactivos (`aria-disabled="true"`).