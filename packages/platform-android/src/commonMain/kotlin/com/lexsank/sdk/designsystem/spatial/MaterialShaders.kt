// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.spatial

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Draws the zenith specular rim highlight and subtle perimeter ring directly
 * in Skia's Draw phase without allocating extra layout nodes.
 */
fun Modifier.sdkSpecularBevel(
    cornerRadius: Dp = 12.dp,
    topHighlightAlpha: Float = 0.14f,
    perimeterAlpha: Float = 0.06f
): Modifier = this.drawWithCache {
    val radiusPx = cornerRadius.toPx()
    val strokePx = 1.dp.toPx()

    // Steep vertical gradient concentrating specular light on the top edge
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
            size = Size(
                width = (size.width - strokePx).coerceAtLeast(0f),
                height = (size.height - strokePx).coerceAtLeast(0f)
            ),
            cornerRadius = CornerRadius(radiusPx, radiusPx),
            style = Stroke(width = strokePx)
        )
    }
}
