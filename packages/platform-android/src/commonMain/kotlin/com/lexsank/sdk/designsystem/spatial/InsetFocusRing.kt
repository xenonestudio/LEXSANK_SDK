// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.spatial

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens

/**
 * Renders an inset focus ring (1dp contrast gap + 2dp ring) immune to clipToBounds().
 */
fun Modifier.sdkInsetFocusRing(
    isFocused: Boolean,
    ringColor: Color = SdkDesignTokens.ColorAccentPrimary.focusRing,
    gapColor: Color = SdkDesignTokens.SurfaceCanvas.backgroundColor,
    cornerRadius: Dp = SdkDesignTokens.RadiusLg
): Modifier = this.drawWithContent {
    drawContent()
    if (isFocused) {
        val gapStroke = 1.dp.toPx()
        val ringStroke = 2.dp.toPx()
        val radius = cornerRadius.toPx()

        drawRoundRect(
            color = gapColor,
            size = size,
            cornerRadius = CornerRadius(radius, radius),
            style = Stroke(width = gapStroke)
        )
        drawRoundRect(
            color = ringColor,
            topLeft = Offset(gapStroke, gapStroke),
            size = Size(
                width = (size.width - gapStroke * 2f).coerceAtLeast(0f),
                height = (size.height - gapStroke * 2f).coerceAtLeast(0f)
            ),
            cornerRadius = CornerRadius(
                (radius - gapStroke).coerceAtLeast(0f),
                (radius - gapStroke).coerceAtLeast(0f)
            ),
            style = Stroke(width = ringStroke)
        )
    }
}
