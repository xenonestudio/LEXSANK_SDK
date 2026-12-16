// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.components.navigation

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import com.lexsank.sdk.designsystem.runtime.rememberA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface
import com.lexsank.sdk.designsystem.tokens.SdkDesignTokens

/**
 * Floating Z3 bottom dock honoring WindowInsets.navigationBars and mutual exclusion
 * with SpatialBottomSheet (retracts downward when [hidden] is true).
 */
@Composable
fun FloatingDock(
    modifier: Modifier = Modifier,
    hidden: Boolean = false,
    content: @Composable RowScope.() -> Unit
) {
    val a11yEnv = rememberA11yEnvironment()
    val hideProgress = remember { Animatable(if (hidden) 1f else 0f) }

    LaunchedEffect(hidden) {
        val spec = a11yEnv.resolveAnimationSpec(SdkDesignTokens.SpringFluid)
        hideProgress.animateTo(if (hidden) 1f else 0f, spec)
    }

    SpatialSurface(
        modifier = modifier
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(bottom = 16.dp)
            .graphicsLayer {
                translationY = hideProgress.value * (size.height * 1.2f)
                alpha = 1f - hideProgress.value
            },
        elevation = ElevationLevel.Floating,
        interactiveLight = true,
        shape = CircleShape
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
            content = content
        )
    }
}
