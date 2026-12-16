// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.controls

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.sdkSpecularBevel
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens
import kotlin.math.roundToInt

enum class BadgeTone { Neutral, Info, Success, Warning, Danger }

@Composable
fun SpatialSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true
) {
    val a11yEnv = rememberA11yEnvironment()
    val progress = remember { Animatable(if (checked) 1f else 0f) }
    val travelPx = with(LocalDensity.current) { 18.dp.toPx() }

    LaunchedEffect(checked) {
        val spec = a11yEnv.resolveAnimationSpec(SdkDesignTokens.SpringSnappy)
        progress.animateTo(if (checked) 1f else 0f, spec)
    }

    Box(
        modifier = modifier
            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
            .semantics(mergeDescendants = true) {
                role = Role.Switch
                toggleableState = if (checked) ToggleableState.On else ToggleableState.Off
                if (!enabled) disabled()
            }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                enabled = enabled
            ) { onCheckedChange(!checked) },
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .size(width = 40.dp, height = 22.dp)
                .clip(CircleShape)
                .background(
                    if (checked) SdkDesignTokens.ColorAccentPrimary.idle
                    else SdkDesignTokens.SurfaceSunken.backgroundColor
                )
                .padding(2.dp),
            contentAlignment = Alignment.CenterStart
        ) {
            Box(
                modifier = Modifier
                    .offset { IntOffset((progress.value * travelPx).roundToInt(), 0) }
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(Color.White)
            )
        }
    }
}

@Composable
fun SpatialBadge(
    tone: BadgeTone = BadgeTone.Neutral,
    pill: Boolean = true,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    val bgColor = when (tone) {
        BadgeTone.Neutral -> SdkDesignTokens.ColorBadgeNeutralBg.idle
        BadgeTone.Info -> SdkDesignTokens.ColorBadgeInfoBg.idle
        BadgeTone.Success -> SdkDesignTokens.ColorBadgeSuccessBg.idle
        BadgeTone.Warning -> SdkDesignTokens.ColorBadgeWarningBg.idle
        BadgeTone.Danger -> SdkDesignTokens.ColorBadgeDangerBg.idle
    }
    val shape = if (pill) CircleShape else RoundedCornerShape(SdkDesignTokens.RadiusXs)

    Row(
        modifier = modifier
            .clip(shape)
            .background(bgColor)
            .sdkSpecularBevel(cornerRadius = if (pill) 999.dp else SdkDesignTokens.RadiusXs, topHighlightAlpha = 0.12f)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        content()
    }
}
