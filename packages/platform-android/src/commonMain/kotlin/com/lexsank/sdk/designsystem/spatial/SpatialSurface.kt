// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.spatial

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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens
import com.lexsank.sdk.designsystem.tokens.SpatialSurfaceToken

enum class ElevationLevel {
    Canvas, Sunken, Raised, Floating, Overlay, Top
}

@Immutable
data class SpatialSurfaceSpec(
    val token: SpatialSurfaceToken,
    val specularBottomColor: Color,
    val cornerRadius: Dp = SdkDesignTokens.RadiusLg
)

fun resolveSpatialSpec(level: ElevationLevel, isLightMode: Boolean = false): SpatialSurfaceSpec {
    val token = when (level) {
        ElevationLevel.Canvas -> if (isLightMode) SdkDesignTokens.SurfaceCanvasLight else SdkDesignTokens.SurfaceCanvas
        ElevationLevel.Sunken -> if (isLightMode) SdkDesignTokens.SurfaceSunkenLight else SdkDesignTokens.SurfaceSunken
        ElevationLevel.Raised -> if (isLightMode) SdkDesignTokens.SurfaceRaisedLight else SdkDesignTokens.SurfaceRaised
        ElevationLevel.Floating -> if (isLightMode) SdkDesignTokens.SurfaceFloatingLight else SdkDesignTokens.SurfaceFloating
        ElevationLevel.Overlay -> if (isLightMode) SdkDesignTokens.SurfaceOverlayLight else SdkDesignTokens.SurfaceOverlay
        ElevationLevel.Top -> if (isLightMode) SdkDesignTokens.SurfaceTopLight else SdkDesignTokens.SurfaceTop
    }
    val bottomAlpha = (token.specularHighlightColor.alpha * 0.25f).coerceIn(0f, 1f)
    return SpatialSurfaceSpec(
        token = token,
        specularBottomColor = token.specularHighlightColor.copy(alpha = bottomAlpha)
    )
}

@Composable
fun SpatialSurface(
    modifier: Modifier = Modifier,
    elevation: ElevationLevel = ElevationLevel.Raised,
    interactiveLight: Boolean = false,
    isFocused: Boolean = false,
    isLightMode: Boolean = false,
    shape: Shape = RoundedCornerShape(SdkDesignTokens.RadiusLg),
    content: @Composable BoxScope.() -> Unit
) {
    val spec = remember(elevation, isLightMode) { resolveSpatialSpec(elevation, isLightMode) }
    val token = spec.token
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
                this.shadowElevation = token.elevation.coerceAtLeast(0.dp).toPx()
                this.shape = shape
                this.clip = true
                this.ambientShadowColor = Color.Black.copy(alpha = token.ambientOcclusionAlpha)
                this.spotShadowColor = Color.Black.copy(alpha = (token.ambientOcclusionAlpha * 1.25f).coerceIn(0f, 1f))
            }
            .background(color = token.backgroundColor, shape = shape)
            .drawWithCache {
                val strokePx = 1.dp.toPx()
                val radiusPx = spec.cornerRadius.toPx()
                val bevelBrush = Brush.verticalGradient(
                    colors = listOf(token.specularHighlightColor, spec.specularBottomColor),
                    startY = 0f,
                    endY = size.height
                )

                onDrawWithContent {
                    drawContent()

                    // 1. Reactive radial glow read strictly in Draw phase (0 recompositions)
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

                    // 2. Zenith specular bevel highlight
                    if (token.specularHighlightColor.alpha > 0f) {
                        drawRoundRect(
                            brush = bevelBrush,
                            size = size,
                            cornerRadius = CornerRadius(radiusPx, radiusPx),
                            style = Stroke(width = strokePx)
                        )
                    }
                }
            }
            .sdkInsetFocusRing(isFocused = isFocused, cornerRadius = spec.cornerRadius),
        content = content
    )
}
