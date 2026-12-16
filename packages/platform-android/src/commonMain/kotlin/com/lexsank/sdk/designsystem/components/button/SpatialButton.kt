// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.button

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.sdkInsetFocusRing
import com.lexsank.sdk.designsystem.spatial.sdkSpecularBevel
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens
import com.lexsank.sdk.designsystem.typography.LocalSdkDensity

enum class SpatialButtonVariant { Primary, Secondary, Ghost, Danger }

@Composable
fun SpatialButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: SpatialButtonVariant = SpatialButtonVariant.Primary,
    enabled: Boolean = true,
    loading: Boolean = false,
    content: @Composable () -> Unit
) {
    val density = LocalSdkDensity.current
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()
    val isFocused by interactionSource.collectIsFocusedAsState()
    val a11yEnv = rememberA11yEnvironment()
    val scaleAnim = remember { Animatable(1f) }
    val isActive = enabled && !loading

    LaunchedEffect(isPressed, isActive) {
        val targetScale = if (isActive && isPressed) 0.965f else 1f
        val spec = a11yEnv.resolveAnimationSpec(SdkDesignTokens.SpringSnappy)
        scaleAnim.animateTo(targetScale, spec)
    }

    val containerColor = when (variant) {
        SpatialButtonVariant.Primary -> SdkDesignTokens.ColorAccentPrimary.idle
        SpatialButtonVariant.Secondary -> SdkDesignTokens.SurfaceRaised.backgroundColor
        SpatialButtonVariant.Ghost -> Color.Transparent
        SpatialButtonVariant.Danger -> SdkDesignTokens.ColorSemanticDanger.idle
    }

    val shape = RoundedCornerShape(SdkDesignTokens.RadiusSm)

    Box(
        modifier = modifier
            .defaultMinSize(minWidth = 64.dp, minHeight = 48.dp)
            .height(density.controlHeight.coerceAtLeast(48.dp))
            .graphicsLayer {
                val s = scaleAnim.value
                scaleX = s
                scaleY = s
                alpha = if (isActive) 1f else 0.50f
            }
            .clip(shape)
            .background(containerColor)
            .then(
                if (variant != SpatialButtonVariant.Ghost) {
                    Modifier.sdkSpecularBevel(cornerRadius = SdkDesignTokens.RadiusSm, topHighlightAlpha = 0.24f)
                } else {
                    Modifier
                }
            )
            .sdkInsetFocusRing(isFocused = isFocused, cornerRadius = SdkDesignTokens.RadiusSm)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                if (!isActive) disabled()
            }
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                enabled = isActive,
                onClick = onClick
            )
            .padding(horizontal = 14.dp),
        contentAlignment = Alignment.Center
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            content()
        }
    }
}
