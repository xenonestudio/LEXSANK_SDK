// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.runtime

import android.content.Context
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.SnapSpec
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

@Immutable
data class AndroidA11yEnvironment(
    val prefersReducedMotion: Boolean,
    val isTalkBackOrTouchExplorationEnabled: Boolean,
    val isPowerSaveMode: Boolean = false
)

fun readAndroidA11yEnvironment(context: Context): AndroidA11yEnvironment {
    val durationScale = runCatching {
        Settings.Global.getFloat(
            context.contentResolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            1.0f
        )
    }.getOrDefault(1.0f)

    val a11yManager = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
    val touchExploration = a11yManager?.isTouchExplorationEnabled ?: false
    val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val powerSave = powerManager?.isPowerSaveMode ?: false

    return AndroidA11yEnvironment(
        prefersReducedMotion = durationScale == 0f,
        isTalkBackOrTouchExplorationEnabled = touchExploration,
        isPowerSaveMode = powerSave
    )
}

@Composable
fun rememberA11yEnvironment(): AndroidA11yEnvironment {
    val context = LocalContext.current
    return remember(context) { readAndroidA11yEnvironment(context) }
}

/**
 * Resolves an AnimationSpec respecting ANIMATOR_DURATION_SCALE == 0 (reduced motion -> SnapSpec).
 */
fun <T> AndroidA11yEnvironment.resolveAnimationSpec(requested: AnimationSpec<T>): AnimationSpec<T> =
    if (prefersReducedMotion) SnapSpec() else requested
