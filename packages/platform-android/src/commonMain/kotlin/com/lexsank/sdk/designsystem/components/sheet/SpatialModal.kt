// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.sheet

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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.primitives.FocusTrapBox
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface

@Composable
fun SpatialModal(
    isOpen: Boolean,
    paneTitleText: String,
    onDismissRequest: () -> Unit,
    returnFocusTo: FocusRequester? = null,
    content: @Composable () -> Unit
) {
    val progress = remember { Animatable(if (isOpen) 1f else 0f) }
    val a11yEnv = rememberA11yEnvironment()

    val spatialSpring = remember(a11yEnv) {
        a11yEnv.resolveAnimationSpec(SpringSpec<Float>(dampingRatio = 1.0f, stiffness = 260f))
    }

    LaunchedEffect(isOpen) {
        progress.animateTo(if (isOpen) 1f else 0f, spatialSpring)
    }

    // Keeps node alive during closing physics; unmounts cleanly at mechanical rest
    if (!isOpen && progress.value <= 0.005f) return

    BackHandler(enabled = isOpen) {
        onDismissRequest()
    }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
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

        FocusTrapBox(
            active = isOpen,
            returnFocusTo = returnFocusTo,
            onEscapeKeyDown = onDismissRequest,
            modifier = Modifier
                .padding(horizontal = 20.dp)
                .fillMaxWidth()
        ) {
            SpatialSurface(
                modifier = Modifier
                    .fillMaxWidth()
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
}
