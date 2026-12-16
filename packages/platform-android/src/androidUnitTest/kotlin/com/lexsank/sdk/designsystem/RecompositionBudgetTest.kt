// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem

import androidx.compose.animation.core.SnapSpec
import androidx.compose.animation.core.SpringSpec
import com.lexsank.sdk.designsystem.runtime.AndroidA11yEnvironment
import com.lexsank.sdk.designsystem.runtime.resolveAnimationSpec
import org.junit.Assert.assertTrue
import org.junit.Test

class RecompositionBudgetTest {

    @Test
    fun reducedMotionDegradesSpringSpecToSnapSpec() {
        val reduced = AndroidA11yEnvironment(
            prefersReducedMotion = true,
            isTalkBackOrTouchExplorationEnabled = false
        )
        val normal = AndroidA11yEnvironment(
            prefersReducedMotion = false,
            isTalkBackOrTouchExplorationEnabled = false
        )
        val spring = SpringSpec<Float>(dampingRatio = 0.78f, stiffness = 500f)

        assertTrue(reduced.resolveAnimationSpec(spring) is SnapSpec<Float>)
        assertTrue(normal.resolveAnimationSpec(spring) is SpringSpec<Float>)
    }
}
