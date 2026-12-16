// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.tabs

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.VectorConverter
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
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
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.runtime.DomainEvent
import com.lexsank.sdk.designsystem.runtime.collectSlice
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.rememberManagedBus
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface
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
    val a11yEnv = rememberA11yEnvironment()

    val offsetAnim = remember { Animatable(Offset.Zero, Offset.VectorConverter) }
    val sizeAnim = remember { Animatable(IntSize.Zero, IntSize.VectorConverter) }

    val snappyOffsetSpring = remember(a11yEnv) {
        a11yEnv.resolveAnimationSpec(SpringSpec<Offset>(dampingRatio = 0.78f, stiffness = 500f))
    }
    val snappySizeSpring = remember(a11yEnv) {
        a11yEnv.resolveAnimationSpec(SpringSpec<IntSize>(dampingRatio = 0.78f, stiffness = 500f))
    }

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
                                .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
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
                                .padding(horizontal = 14.dp, vertical = 10.dp),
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
