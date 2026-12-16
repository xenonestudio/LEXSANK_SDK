// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.layout

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.SpatialSurface
import com.lexsank.sdk.designsystem.typography.LocalSdkDensity

enum class BentoSpan(val columns: Int) {
    Single(1),
    Wide(2),
    Full(4)
}

@Composable
fun BentoRow(
    modifier: Modifier = Modifier,
    gap: Dp = LocalSdkDensity.current.gridGap,
    content: @Composable RowScope.() -> Unit
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(gap),
        content = content
    )
}

@Composable
fun RowScope.BentoCell(
    span: BentoSpan = BentoSpan.Single,
    modifier: Modifier = Modifier,
    interactiveLight: Boolean = true,
    content: @Composable BoxScope.() -> Unit
) {
    val density = LocalSdkDensity.current
    SpatialSurface(
        modifier = modifier.weight(span.columns.toFloat()),
        elevation = ElevationLevel.Raised,
        interactiveLight = interactiveLight,
        shape = RoundedCornerShape(density.outerCardRadius)
    ) {
        Box(
            modifier = Modifier.padding(density.cardPadding),
            content = content
        )
    }
}
