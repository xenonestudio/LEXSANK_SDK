// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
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
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface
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
    val a11yEnv = rememberA11yEnvironment()
    val screenHeightPx = with(density) { LocalConfiguration.current.screenHeightDp.dp.toPx() }
    val peekOffsetPx = screenHeightPx * (1f - peekFraction)

    val offsetY = remember { Animatable(screenHeightPx) }
    val scope = rememberCoroutineScope()

    val sheetSpring = remember(a11yEnv) {
        a11yEnv.resolveAnimationSpec(SpringSpec<Float>(dampingRatio = 0.92f, stiffness = 300f))
    }

    LaunchedEffect(isOpen) {
        if (isOpen) {
            offsetY.animateTo(peekOffsetPx, sheetSpring)
        } else {
            offsetY.animateTo(screenHeightPx, sheetSpring)
        }
    }

    if (!isOpen && offsetY.value >= screenHeightPx - 2f) return

    BackHandler(enabled = isOpen) {
        onDismiss()
    }

    Box(modifier = Modifier.fillMaxSize()) {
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
                            val minTopPx = with(density) { 48.dp.toPx() }
                            // Logarithmic rubber-banding above the top detent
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
                                velocity > 1200f || offsetY.value > screenHeightPx * 0.75f -> {
                                    offsetY.animateTo(screenHeightPx, sheetSpring, initialVelocity = velocity)
                                    onDismiss()
                                }
                                velocity < -900f || offsetY.value < peekOffsetPx * 0.5f -> {
                                    val expandedTop = with(density) { 48.dp.toPx() }
                                    offsetY.animateTo(expandedTop, sheetSpring, initialVelocity = velocity)
                                }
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
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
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
