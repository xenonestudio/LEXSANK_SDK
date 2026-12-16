// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.feedback

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens

/**
 * CLS=0 layout-matched skeleton with Draw-phase Skia shimmer (0 recompositions).
 * Respects ANIMATOR_DURATION_SCALE == 0 by freezing shimmer when reduced motion is active.
 */
@Composable
fun SpatialSkeleton(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(SdkDesignTokens.RadiusSm)
) {
    val a11yEnv = rememberA11yEnvironment()
    val progress = if (a11yEnv.prefersReducedMotion) {
        0.5f
    } else {
        val transition = rememberInfiniteTransition(label = "SpatialShimmer")
        val anim by transition.animateFloat(
            initialValue = -1f,
            targetValue = 2f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1800, easing = LinearEasing),
                repeatMode = RepeatMode.Restart
            ),
            label = "ShimmerOffset"
        )
        anim
    }

    Box(
        modifier = modifier
            .clip(shape)
            .background(SdkDesignTokens.SurfaceSunken.backgroundColor)
            .drawWithContent {
                drawContent()
                if (!a11yEnv.prefersReducedMotion) {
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
            }
    )
}

@Composable
fun SpatialEmptyState(
    icon: (@Composable () -> Unit)? = null,
    title: @Composable () -> Unit,
    description: @Composable () -> Unit,
    action: (@Composable () -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    SpatialSurface(
        modifier = modifier,
        elevation = ElevationLevel.Sunken,
        shape = RoundedCornerShape(SdkDesignTokens.RadiusLg)
    ) {
        Column(
            modifier = Modifier.padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (icon != null) {
                SpatialSurface(
                    modifier = Modifier.size(48.dp),
                    elevation = ElevationLevel.Raised,
                    shape = RoundedCornerShape(SdkDesignTokens.RadiusMd)
                ) {
                    Box(modifier = Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                        icon()
                    }
                }
            }
            title()
            description()
            if (action != null) {
                action()
            }
        }
    }
}
