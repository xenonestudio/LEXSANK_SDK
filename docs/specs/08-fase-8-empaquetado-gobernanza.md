# Fase 8: Empaquetado, Versionado Semántico, Gobernanza de API y Adopción Multiplataforma

## 1. Propósito y Fronteras Arquitectónicas

La **Fase 8** cierra el ciclo de ingeniería del SDK definiendo cómo los artefactos compilados llegan a los equipos de producto en **Web** y **Android**, cómo evolucionan las interfaces públicas sin romper aplicaciones en producción y cómo se habilita una adopción progresiva (incluso conviviendo con sistemas heredados como Material 2/3, Bootstrap o CSS legado).

Sus cuatro ejes operativos son:

1. **Distribución Modular y Tree-Shaking Real**: Empaquetado ESM puro con `sideEffects: false` y subpath exports en Web, junto con artefactos Maven/Gradle desacoplados con *Binary Compatibility Validator* en Android.
2. **Gobernanza de Contratos y Versionado Semántico Estricto (SemVer)**: Protección automática contra cambios rupturistas en tokens OKLCH, eventos del `ReactiveBus` y firmas de componentes mediante análisis estático de API en CI.
3. **Ecosistema de Consumo Dual (Librería + CLI / Registry)**: Soporte tanto para consumo tradicional vía gestor de dependencias (`npm` / `Maven Central`) como para eyección editable (*copy-paste* estilo `shadcn` registry) cuando un producto requiere personalizar profundamente la capa visual manteniendo intactos los núcleos `core-*`.
4. **Estrategia de Adopción Incremental (*Strangler Fig Pattern*)**: Puentes de interoperabilidad que permiten migrar pantalla por pantalla o componente por componente sin reescrituras globales ni duplicación de fuentes de verdad.

---

## 2. Estrategia de Empaquetado y Distribución

### 2.1 Distribución en Web (NPM + Subpath Exports + Registry CLI)

Cada paquete del ecosistema Web se compila con `tsup` / `Rollup` generando salidas ESM estrictas con declaraciones TypeScript (`.d.ts`) y mapas de origen, garantizando que importar un único componente no arrastre el resto de la librería.

```json
{
  "name": "@sdk/platform-web",
  "version": "1.0.0",
  "type": "module",
  "sideEffects": [
    "./styles/*.css"
  ],
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./surface": {
      "types": "./dist/primitives/spatial-surface.d.ts",
      "import": "./dist/primitives/spatial-surface.js"
    },
    "./tabs": {
      "types": "./dist/components/tabs/spatial-tabs.d.ts",
      "import": "./dist/components/tabs/spatial-tabs.js"
    },
    "./dialog": {
      "types": "./dist/components/dialog/spatial-dialog.d.ts",
      "import": "./dist/components/dialog/spatial-dialog.js"
    },
    "./styles.css": "./styles/base.css"
  },
  "peerDependencies": {
    "react": "^18.3.0 || ^19.0.0",
    "react-dom": "^18.3.0 || ^19.0.0",
    "tailwindcss": "^4.1.0"
  }
}
```

#### Registry Privado / Público Compatible con `shadcn` CLI
Para equipos que desean poseer y editar directamente el código fuente de los componentes visuales (`SpatialTabs`, `SpatialDialog`) pero mantener sincronizados los motores de físicas, bus y tokens como dependencias inmutables:

* Se expone un `registry.json` que instala `@sdk/core-bus`, `@sdk/core-kinematics` y `@sdk/core-a11y` vía NPM y copia únicamente los archivos de presentación en `src/components/sdk/`.

### 2.2 Distribución en Android (Artefactos Maven Modulares y BOM)

Para evitar conflictos de versiones entre módulos en proyectos Android / Kotlin Multiplatform, se publica un **Bill of Materials (`sdk-bom`)** junto con artefactos granulares:

```kotlin
// build.gradle.kts de la aplicación consumidora
dependencies {
    // 1. BOM que alinea todas las versiones internas del SDK
    implementation(platform("com.sdk.designsystem:sdk-bom:1.0.0"))

    // 2. Módulos granulares según necesidad
    implementation("com.sdk.designsystem:sdk-tokens")
    implementation("com.sdk.designsystem:sdk-runtime")
    implementation("com.sdk.designsystem:sdk-spatial")
    implementation("com.sdk.designsystem:sdk-components")

    // 3. Puente opcional para migración gradual desde Android XML Views
    implementation("com.sdk.designsystem:sdk-xml-bridge")
}
```

---

## 3. Gobernanza de API y Versionado Semántico (SemVer)

La evolución del SDK se rige por reglas automatizadas de compatibilidad binaria y de contratos:

| Tipo de Cambio | Impacto SemVer | Regla de Gobernanza y Herramienta de Control |
| :--- | :--- | :--- |
| **Nuevo componente, nuevo token semántico o nuevo preset de resorte** | `MINOR` (`1.x.0`) | Permitido sin restricciones; requiere pruebas de presupuesto 120 FPS y $\Delta E_{00}$. |
| **Ajuste fino de constantes físicas ($\Delta k \le 5\%$) o corrección de accesibilidad** | `PATCH` (`1.0.x`) | No debe alterar firmas públicas ni romper contratos de estado del `ReactiveBus`. |
| **Eliminación/renombrado de token, evento de dominio o prop pública** | `MAJOR` (`x.0.0`) | Prohibido en ramas `minor`/`patch`; requiere *codemod* automatizado de migración. |
| **Deprecación controlada** | `MINOR` (`1.x.0`) | Uso obligatorio de `@Deprecated` (Kotlin) y `@deprecated` JSDoc + aviso en consola `devMode` durante al menos 2 ciclos `MINOR`. |

### Control Automatizado de Superficie Pública en CI
* **Web**: `@microsoft/api-extractor` genera archivos `api-report.md` por paquete. Cualquier modificación no intencional en tipos exportados falla el *build* hasta ser aprobada explícitamente.
* **Android**: El plugin oficial `org.jetbrains.kotlinx.binary-compatibility-validator` (`apiCheck`) valida que la firma ABI de los artefactos `.aar` y `.klib` permanezca 100% retrocompatible.

---

## 4. Estrategia de Adopción Incremental (*Strangler Fig Pattern*)

Ningún equipo de ingeniería puede detener el desarrollo de producto durante meses para reescribir toda su interfaz. El SDK implementa tres mecanismos de convivencia pacífica:

### 4.1 Aislamiento de Estilos en Web (Zero-Collision CSS)
* Todas las utilidades ópticas y variables internas utilizan el prefijo `--sdk-*` y capas explícitas de cascada CSS (`@layer sdk.tokens, sdk.base, sdk.components`), evitando colisiones con hojas de estilo globales heredadas (Bootstrap, BEM antiguo o CSS Modules).
* Los portales (`SpatialDialog`, `Popover`, `Tooltip`) se montan dentro de un contenedor raíz controlado (`<SdkPortalRoot>`) que hereda el contexto de tema OKLCH y la pila `FocusTrapStack`.

### 4.2 Puente de Interoperabilidad XML $\leftrightarrow$ Compose en Android (`sdk-xml-bridge`)
Siguiendo el patrón de resolución dinámica de temas (inspirado en `resolveThemeX` de *Compose Unstyled*), las aplicaciones Android que migran desde vistas XML tradicionales pueden leer atributos de su tema XML actual dentro de `SpatialSurface` mientras completan la transición hacia `GeneratedTokens.kt`:

```kotlin
package com.sdk.designsystem.bridge

import android.content.Context
import android.util.TypedValue
import androidx.annotation.AttrRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

/**
 * Permite que componentes del SDK adopten colores de un tema Android XML legado
 * durante una migración pantalla por pantalla, evitando mantener dos fuentes de verdad.
 */
@Composable
fun rememberLegacyXmlColor(@AttrRes attrResId: Int, fallback: Color): Color {
    val context: Context = LocalContext.current
    return remember(context, attrResId) {
        val typedValue = TypedValue()
        val resolved = context.theme.resolveAttribute(attrResId, typedValue, true)
        if (resolved && typedValue.type in TypedValue.TYPE_FIRST_COLOR_INT..TypedValue.TYPE_LAST_COLOR_INT) {
            Color(typedValue.data)
        } else {
            fallback
        }
    }
}
```

### 4.3 Hoja de Ruta de Adopción en Productos Existentes

1. **Paso 1 — Inyección de Tokens (`core-tokens`)**: Integrar `tokens.generated.css` y `GeneratedTokens.kt` en la aplicación anfitriona sin reemplazar aún ningún componente visual.
2. **Paso 2 — Adopción de Superficies y Capas Modales**: Sustituir contenedores de tarjetas (`Card`), pestañas (`Tabs`) y modales (`Dialog`/`BottomSheet`) por `SpatialSurface`, `SpatialTabs` y `SpatialModal` en flujos nuevos o de alto tráfico.
3. **Paso 3 — Unificación de Motores de Movimiento**: Reemplazar animaciones imperativas dispersas por los perfiles físicos calibrados (`snappy`, `fluid`, `spatial`), activando el gobernador automático de `prefers-reduced-motion`.
4. **Paso 4 — Deprecación del Sistema Heredado**: Una vez cubierta la paridad funcional y superadas las auditorías WCAG 2.2 AA y 120 FPS de la Fase 7, eliminar las dependencias de UI antiguas (`@material/web`, Material Views XML, CSS legado).

---

## 5. Checklist Final de Lanzamiento v1.0.0 (Release Readiness)

Antes de etiquetar `v1.0.0` en producción, el equipo de arquitectura valida los siguientes 6 criterios finales:

1. **Paridad de Tokens**: 100% de tokens OKLCH, radios, elevaciones y resortes compilados desde una única fuente JSON hacia Web y Android con $\Delta E_{00} < 1.0$.
2. **Aislamiento Arquitectónico**: 0 importaciones de plataforma dentro de `core-tokens`, `core-bus`, `core-kinematics` y `core-a11y`.
3. **Presupuesto de Rendimiento**: Tiempo de fotograma P95 $\le 2.5\text{ ms}$ en Web y $\le 4.5\text{ ms}$ en Android bajo carga de $120\text{ Hz}$, con `CLS = 0` y `0` recomposiciones en fase de gesto.
4. **Certificación de Memoria**: `0` fugas tras $10,000$ ciclos de montaje/desmontaje verificados por `WeakRef` y `LeakCanary`.
5. **Accesibilidad Estructural**: Cumplimiento íntegro de WCAG 2.2 AA (navegación por teclado, `RovingTabindex`, `FocusTrapStack` LIFO, `InsetFocusRing` y `reduced-motion`).
6. **Contratos Bloqueados**: Reportes de `api-extractor` (Web) y `binary-compatibility-validator` (Android) verificados y firmados en CI.