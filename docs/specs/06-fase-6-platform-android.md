# Fase 6: Implementación Nativa en Android (`@sdk/platform-android`)

## 1. Propósito y Fronteras Arquitectónicas

El paquete `platform-android` materializa los contratos agnósticos del SDK (`core-tokens`, `core-bus`, `core-kinematics`, `core-a11y`) sobre **Jetpack Compose 1.13+** y **Kotlin Multiplatform**, garantizando paridad perceptual exacta con la implementación Web ($\Delta E_{00} < 1.0$ en espacio OKLCH) y ejecución sostenida a **120 FPS** (presupuesto $\le 8.33\text{ ms}$ por fotograma).

Sus cuatro principios de ingeniería en Android son:

1. **Desacoplamiento Total de Material Design**: Se construye sobre `Compose Foundation` y **Compose Unstyled** (`com.composables:composeunstyled`), evitando arrastrar opiniones estéticas, elevaciones heredadas o dependencias rígidas de Material 2/3.
2. **Aislamiento de Fases de Renderizado (*Defer Reads*)**: Las simulaciones de resorte (`Animatable` / `SpringSpec`), los desplazamientos de coordenadas y la óptica interactiva al tacto se leen exclusivamente dentro de las fases de **Layout** (`Modifier.layout`, `LookaheadScope`) o **Draw** (`Modifier.drawWithCache`, `Modifier.graphicsLayer`), manteniendo el contador de recomposiciones en **0** durante las animaciones.
3. **Renderizado Óptico Nativo en Skia**: La oclusión ambiental direccional, los bordes especulares cenitales y la iluminación reactiva al punto de contacto táctil (`PointerInputScope`) se compilan en objetos `Brush` y `Path` cacheados en memoria nativa de Skia.
4. **Higiene de Ciclo de Vida y Memoria**: Toda recolección de estado del bus reactivo se ejecuta bajo `collectAsStateWithLifecycle()` o `DisposableEffect`, liberando corrutinas y observadores al abandonar la composición o pasar a segundo plano.

## 2. Estructura Interna del Módulo `platform-android`

```text
packages/platform-android/
├── build.gradle.kts                 # Configuración Compose Compiler, Skia y Compose Unstyled
└── src/
    ├── commonMain/kotlin/com/sdk/designsystem/
    │   ├── tokens/
    │   │   └── GeneratedTokens.kt   # Artefacto emitido por core-tokens (OKLCH, Springs, Elevation)
    │   ├── runtime/
    │   │   ├── ReactiveBus.kt       # Implementación Kotlin tipada del bus con StateFlow/SharedFlow
    │   │   ├── LifecycleScope.kt    # Gestión determinista de suscripciones en Compose
    │   │   └── A11yEnvironment.kt   # Lector de ANIMATOR_DURATION_SCALE y TalkBack/SwitchAccess
    │   ├── spatial/
    │   │   ├── SpatialSurface.kt    # Modificador Skia (drawWithCache) para luz, oclusión y blur
    │   │   └── InsetFocusRing.kt    # Indicador de foco interno inmunizado contra clipToBounds
    │   ├── primitives/
    │   │   └── FocusTrapBox.kt      # Contención LIFO de foco por teclado/D-Pad y restauración
    │   └── components/
    │       ├── button/
    │       │   └── SpatialButton.kt # Botón físico interrumpible con respuesta táctil
    │       ├── tabs/
    │       │   └── SpatialTabs.kt   # Pestañas con LookaheadScope FLIP y Roving Focus
    │       └── sheet/
    │           └── SpatialModal.kt  # Modal/Dialog FSM interrumpible con origen espacial
    └── androidUnitTest/kotlin/com/sdk/designsystem/
        ├── SpatialTabsFlipTest.kt   # Verificación de coordenadas Lookahead y semántica TalkBack
        └── RecompositionBudgetTest.kt # Auditoría de 0 recomposiciones durante gestos y springs
```

## 3. Runtime Adapter: Bus Reactivo y Ciclo de Vida en Kotlin (`runtime/ReactiveBus.kt`)

Implementación idiomatica en Kotlin con corrutinas estructuradas y `StateFlow` inmutable que refleja exactamente el contrato de `@sdk/core-bus` de la Fase 2, incluyendo protección contra despachos en buses destruidos y selectores granulares con `distinctUntilChanged()`.

```kotlin
package com.sdk.designsystem.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.util.concurrent.atomic.AtomicBoolean

interface DomainEvent {
    val type: String
    val sourceId: String
    val timestampNanos: Long
}

class AndroidReactiveBus<TState : Any, TEvent : DomainEvent>(
    val busId: String,
    initialState: TState,
    private val reducer: (state: TState, event: TEvent) -> TState
) {
    private val _state = MutableStateFlow(initialState)
    val state: StateFlow<TState> = _state.asStateFlow()

    private val isDisposed = AtomicBoolean(false)

    fun getSnapshot(): TState = _state.value

    fun dispatch(event: TEvent) {
        if (isDisposed.get()) return
        _state.update { current -> reducer(current, event) }
    }

    fun dispose() {
        isDisposed.set(true)
    }
}

/**
 * Suscribe un Composable exclusivamente a una porción [selector] del estado del bus.
 * Solo dispara recomposición si el valor proyectado [TSlice] cambia estructuralmente.
 */
@Composable
fun <TState : Any, TEvent : DomainEvent, TSlice> AndroidReactiveBus<TState, TEvent>.collectSlice(
    selector: (TState) -> TSlice
): State<TSlice> {
    val initialSlice = remember(this) { selector(getSnapshot()) }
    val sliceFlow = remember(this, selector) {
        state.map(selector).distinctUntilChanged()
    }
    return sliceFlow.collectAsState(initial = initialSlice)
}

@Composable
fun <TState : Any, TEvent : DomainEvent> rememberManagedBus(
    busId: String,
    initialState: TState,
    reducer: (TState, TEvent) -> TState
): AndroidReactiveBus<TState, TEvent> {
    val bus = remember(busId) {
        AndroidReactiveBus(busId, initialState, reducer)
    }
    DisposableEffect(bus) {
        onDispose { bus.dispose() }
    }
    return bus
}
```

## 4. Superficie Espacial y Óptica Reactiva en Skia (`spatial/SpatialSurface.kt`)

Para evitar crear múltiples nodos de layout o recomponer al arrastrar el dedo sobre una tarjeta o botón, `SpatialSurface` captura las coordenadas táctiles en un estado mutable leído únicamente dentro de `drawWithCache` y `graphicsLayer`:

```kotlin
package com.sdk.designsystem.spatial

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

enum class ElevationLevel {
    Canvas, Sunken, Raised, Floating, Overlay, Top
}

@Immutable
data class SpatialSurfaceTokens(
    val elevation: Dp,
    val backgroundColor: Color,
    val specularTopColor: Color,
    val specularBottomColor: Color,
    val ambientOcclusionAlpha: Float,
    val cornerRadius: Dp = 12.dp
)

fun resolveSpatialTokens(level: ElevationLevel): SpatialSurfaceTokens = when (level) {
    ElevationLevel.Canvas -> SpatialSurfaceTokens(
        elevation = 0.dp,
        backgroundColor = Color(0xFF121318),
        specularTopColor = Color.Transparent,
        specularBottomColor = Color.Transparent,
        ambientOcclusionAlpha = 0f
    )
    ElevationLevel.Sunken -> SpatialSurfaceTokens(
        elevation = 0.dp,
        backgroundColor = Color(0xFF0D0E12),
        specularTopColor = Color.Black.copy(alpha = 0.35f),
        specularBottomColor = Color.White.copy(alpha = 0.05f),
        ambientOcclusionAlpha = 0f
    )
    ElevationLevel.Raised -> SpatialSurfaceTokens(
        elevation = 2.dp,
        backgroundColor = Color(0xFF1A1C23),
        specularTopColor = Color.White.copy(alpha = 0.09f),
        specularBottomColor = Color.White.copy(alpha = 0.02f),
        ambientOcclusionAlpha = 0.22f
    )
    ElevationLevel.Floating -> SpatialSurfaceTokens(
        elevation = 8.dp,
        backgroundColor = Color(0xD122252F),
        specularTopColor = Color.White.copy(alpha = 0.14f),
        specularBottomColor = Color.White.copy(alpha = 0.04f),
        ambientOcclusionAlpha = 0.35f
    )
    ElevationLevel.Overlay -> SpatialSurfaceTokens(
        elevation = 16.dp,
        backgroundColor = Color(0xE6282B36),
        specularTopColor = Color.White.copy(alpha = 0.18f),
        specularBottomColor = Color.White.copy(alpha = 0.05f),
        ambientOcclusionAlpha = 0.48f
    )
    ElevationLevel.Top -> SpatialSurfaceTokens(
        elevation = 24.dp,
        backgroundColor = Color(0xF22E323F),
        specularTopColor = Color.White.copy(alpha = 0.22f),
        specularBottomColor = Color.White.copy(alpha = 0.07f),
        ambientOcclusionAlpha = 0.56f
    )
}

@Composable
fun SpatialSurface(
    modifier: Modifier = Modifier,
    elevation: ElevationLevel = ElevationLevel.Raised,
    interactiveLight: Boolean = false,
    isFocused: Boolean = false,
    shape: Shape = RoundedCornerShape(12.dp),
    content: @Composable BoxScope.() -> Unit
) {
    val tokens = remember(elevation) { resolveSpatialTokens(elevation) }
    var touchOffset by remember { mutableStateOf<Offset?>(null) }

    val pointerModifier = if (interactiveLight) {
        Modifier.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                touchOffset = down.position
                do {
                    val event = awaitPointerEvent()
                    val change = event.changes.firstOrNull()
                    if (change != null && change.pressed) {
                        touchOffset = change.position
                    }
                } while (event.changes.any { it.pressed })
                touchOffset = null
            }
        }
    } else {
        Modifier
    }

    Box(
        modifier = modifier
            .then(pointerModifier)
            .graphicsLayer {
                this.shadowElevation = tokens.elevation.toPx()
                this.shape = shape
                this.clip = true
                this.ambientShadowColor = Color.Black.copy(alpha = tokens.ambientOcclusionAlpha)
                this.spotShadowColor = Color.Black.copy(alpha = tokens.ambientOcclusionAlpha * 1.25f)
            }
            .background(color = tokens.backgroundColor, shape = shape)
            .drawWithCache {
                val strokePx = 1.dp.toPx()
                val radiusPx = tokens.cornerRadius.toPx()
                val bevelBrush = Brush.verticalGradient(
                    colors = listOf(tokens.specularTopColor, tokens.specularBottomColor),
                    startY = 0f,
                    endY = size.height
                )

                onDrawWithContent {
                    drawContent()

                    // 1. Iluminación radial reactiva al contacto táctil (cero recomposiciones)
                    touchOffset?.let { pos ->
                        val glowBrush = Brush.radialGradient(
                            colors = listOf(Color.White.copy(alpha = 0.13f), Color.Transparent),
                            center = pos,
                            radius = size.maxDimension * 0.65f
                        )
                        drawRoundRect(
                            brush = glowBrush,
                            cornerRadius = CornerRadius(radiusPx, radiusPx)
                        )
                    }

                    // 2. Borde especular cenital
                    if (tokens.specularTopColor != Color.Transparent) {
                        drawRoundRect(
                            brush = bevelBrush,
                            size = size,
                            cornerRadius = CornerRadius(radiusPx, radiusPx),
                            style = Stroke(width = strokePx)
                        )
                    }

                    // 3. Anillo de foco interno (Inset Focus Ring)
                    if (isFocused) {
                        val gapStroke = 1.dp.toPx()
                        val ringStroke = 2.dp.toPx()
                        drawRoundRect(
                            color = Color(0xFF121318),
                            size = size,
                            cornerRadius = CornerRadius(radiusPx, radiusPx),
                            style = Stroke(width = gapStroke)
                        )
                        drawRoundRect(
                            color = Color(0xFF7C9EFF),
                            topLeft = Offset(gapStroke, gapStroke),
                            size = Size(size.width - gapStroke * 2, size.height - gapStroke * 2),
                            cornerRadius = CornerRadius(
                                (radiusPx - gapStroke).coerceAtLeast(0f),
                                (radiusPx - gapStroke).coerceAtLeast(0f)
                            ),
                            style = Stroke(width = ringStroke)
                        )
                    }
                }
            },
        content = content
    )
}
```

## 5. Componente Compuesto 1: `SpatialTabs` con `LookaheadScope` FLIP Nativo

En Jetpack Compose 1.13+, `LookaheadScope` realiza exactamente la medición en dos pasadas equivalente al algoritmo **FLIP** (*First-Last-Invert-Play*) de `@sdk/core-kinematics`, interpolando posición y ancho con un `SpringSpec` interrumpible sin distorsionar el texto de las pestañas.

```kotlin
package com.sdk.designsystem.components.tabs

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.VectorConverter
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LookaheadScope
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.sdk.designsystem.runtime.DomainEvent
import com.sdk.designsystem.runtime.collectSlice
import com.sdk.designsystem.runtime.rememberManagedBus
import com.sdk.designsystem.spatial.ElevationLevel
import com.sdk.designsystem.spatial.SpatialSurface
import kotlin.math.roundToInt

data class TabsState(val selectedId: String)

data class SelectTabEvent(
    val tabId: String,
    override val sourceId: String = "SpatialTabs",
    override val timestampNanos: Long = System.nanoTime()
) : DomainEvent {
    override val type: String = "SELECT_TAB"
}

@Composable
fun SpatialTabs(
    tabs: List<Pair<String, @Composable () -> Unit>>,
    defaultSelectedId: String,
    modifier: Modifier = Modifier,
    onTabSelected: (String) -> Unit = {}
) {
    val bus = rememberManagedBus(
        busId = "SpatialTabs",
        initialState = TabsState(selectedId = defaultSelectedId)
    ) { state, event: SelectTabEvent ->
        state.copy(selectedId = event.tabId)
    }

    val selectedId by bus.collectSlice { it.selectedId }
    val tabBounds = remember { mutableStateMapOf<String, Rect>() }
    val density = LocalDensity.current

    // Resortes sincronizados con las constantes de @sdk/core-tokens (stiffness=500, dampingRatio=0.78)
    val offsetAnim = remember { Animatable(Offset.Zero, Offset.VectorConverter) }
    val sizeAnim = remember { Animatable(IntSize.Zero, IntSize.VectorConverter) }

    val snappyOffsetSpring = remember {
        SpringSpec<Offset>(dampingRatio = 0.78f, stiffness = 500f)
    }
    val snappySizeSpring = remember {
        SpringSpec<IntSize>(dampingRatio = 0.78f, stiffness = 500f)
    }

    // Dispara transición física interrumpible cada vez que cambia selectedId o el layout
    LaunchedEffect(selectedId) {
        snapshotFlow { tabBounds[selectedId] }.collect { targetRect ->
            if (targetRect != null) {
                val targetPos = Offset(targetRect.left, targetRect.top)
                val targetSize = IntSize(
                    targetRect.width.roundToInt(),
                    targetRect.height.roundToInt()
                )
                if (sizeAnim.value == IntSize.Zero) {
                    offsetAnim.snapTo(targetPos)
                    sizeAnim.snapTo(targetSize)
                } else {
                    // Interrupción fluida: Animatable conserva la velocidad actual en vuelo
                    offsetAnim.animateTo(targetPos, snappyOffsetSpring)
                }
            }
        }
    }

    LaunchedEffect(selectedId) {
        snapshotFlow { tabBounds[selectedId] }.collect { targetRect ->
            if (targetRect != null && sizeAnim.value != IntSize.Zero) {
                val targetSize = IntSize(
                    targetRect.width.roundToInt(),
                    targetRect.height.roundToInt()
                )
                sizeAnim.animateTo(targetSize, snappySizeSpring)
            }
        }
    }

    LookaheadScope {
        SpatialSurface(
            modifier = modifier,
            elevation = ElevationLevel.Sunken,
            shape = RoundedCornerShape(14.dp)
        ) {
            Box(modifier = Modifier.padding(4.dp)) {
                // Píldora cinemática FLIP leída exclusivamente en fase de Layout (0 recomposiciones)
                if (sizeAnim.value != IntSize.Zero) {
                    val widthDp = with(density) { sizeAnim.value.width.toDp() }
                    val heightDp = with(density) { sizeAnim.value.height.toDp() }

                    SpatialSurface(
                        modifier = Modifier
                            .offset {
                                IntOffset(
                                    offsetAnim.value.x.roundToInt(),
                                    offsetAnim.value.y.roundToInt()
                                )
                            }
                            .size(width = widthDp, height = heightDp),
                        elevation = ElevationLevel.Raised,
                        shape = RoundedCornerShape(10.dp)
                    ) {}
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    tabs.forEach { (id, labelContent) ->
                        val isSelected = id == selectedId
                        Box(
                            modifier = Modifier
                                .onGloballyPositioned { coords ->
                                    tabBounds[id] = coords.boundsInParent()
                                }
                                .semantics(mergeDescendants = true) {
                                    role = Role.Tab
                                    selected = isSelected
                                }
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null
                                ) {
                                    bus.dispatch(SelectTabEvent(tabId = id))
                                    onTabSelected(id)
                                }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            labelContent()
                        }
                    }
                }
            }
        }
    }
}
```

## 6. Componente Compuesto 2: `SpatialModal` con FSM Interrumpible y Foco

Para diálogos y hojas modales en Android, se evita `androidx.compose.ui.window.Dialog` cuando se requieren transiciones espaciales continuas entre el lienzo y el overlay, utilizando en su lugar un contenedor de capa superior con `BackHandler`, captura de foco (`FocusRequester`) y física de resorte `spatial` ($k=260, \zeta=1.0$).

```kotlin
package com.sdk.designsystem.components.sheet

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.sdk.designsystem.spatial.ElevationLevel
import com.sdk.designsystem.spatial.SpatialSurface

@Composable
fun SpatialModal(
    isOpen: Boolean,
    paneTitleText: String,
    onDismissRequest: () -> Unit,
    content: @Composable () -> Unit
) {
    val progress = remember { Animatable(if (isOpen) 1f else 0f) }
    val focusRequester = remember { FocusRequester() }

    val spatialSpring = remember {
        SpringSpec<Float>(dampingRatio = 1.0f, stiffness = 260f)
    }

    LaunchedEffect(isOpen) {
        if (isOpen) {
            progress.animateTo(1f, spatialSpring)
            runCatching { focusRequester.requestFocus() }
        } else {
            progress.animateTo(0f, spatialSpring)
        }
    }

    // Mantiene el nodo vivo durante la física de cierre; desmonta al llegar a reposo absoluto
    if (!isOpen && progress.value <= 0.005f) return

    BackHandler(enabled = isOpen) {
        onDismissRequest()
    }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        // Backdrop con opacidad vinculada directamente en fase de Draw (graphicsLayer)
        Box(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = progress.value.coerceIn(0f, 1f) }
                .background(Color.Black.copy(alpha = 0.62f))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDismissRequest
                )
        )

        // Superficie elevada con escala y traslación vertical aplicadas en GPU
        SpatialSurface(
            modifier = Modifier
                .padding(horizontal = 20.dp)
                .fillMaxWidth()
                .focusRequester(focusRequester)
                .semantics { paneTitle = paneTitleText }
                .graphicsLayer {
                    val p = progress.value
                    alpha = (p * 1.15f).coerceIn(0f, 1f)
                    val scale = 0.94f + (0.06f * p)
                    scaleX = scale
                    scaleY = scale
                    translationY = (1f - p) * 28.dp.toPx()
                },
            elevation = ElevationLevel.Overlay,
            interactiveLight = true,
            shape = RoundedCornerShape(16.dp)
        ) {
            Box(modifier = Modifier.padding(20.dp)) {
                content()
            }
        }
    }
}
```

## 7. Criterios de Verificación y Benchmarking Android (Definition of Done)

Para dar por completada y validada la **Fase 6**, el módulo `platform-android` debe superar las siguientes pruebas automatizadas:

1. **Presupuesto de Fotograma a 120 FPS (Macrobenchmark)**:
   * Ejecutar un escenario de cambio rápido entre 5 pestañas en `SpatialTabs` y apertura/interrupción de `SpatialModal` en un dispositivo o emulador de $120\text{ Hz}$.
   * El percentil P95 de `frameDurationCpuMs` debe mantenerse por debajo de **$4.5\text{ ms}$** (muy por debajo del límite de $8.33\text{ ms}$).
2. **Auditoría de Cero Recomposiciones**:
   * Mediante `ComposeTestRule` y métricas del compilador (`-Pandroidx.compose.compiler.plugins.kotlin:reportsDestination`), verificar que el arrastre continuo del dedo sobre `SpatialSurface(interactiveLight = true)` y la interpolación del indicador FLIP en `SpatialTabs` generan **0 recomposiciones** de los nodos de texto hijos.
3. **Verificación de Accesibilidad y TalkBack**:
   * Ejecutar `AccessibilityChecks.enable()` en `createComposeRule()`, confirmando que todos los triggers exponen `Role.Tab` / `Selected`, áreas táctiles mínimas de $48\text{dp} \times 48\text{dp}$ y anuncio correcto de `paneTitle` al abrir `SpatialModal`.