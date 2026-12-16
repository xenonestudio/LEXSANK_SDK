// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.typography

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class DensityMode { Compact, Comfortable, Spacious }

@Immutable
data class SdkDensityMetrics(
    val controlHeight: Dp,
    val cardPadding: Dp,
    val gridGap: Dp,
    val innerRadius: Dp = 8.dp
) {
    /** Automatically enforces the Concentric Curvature Law: R_ext = R_int + Padding */
    val outerCardRadius: Dp get() = innerRadius + cardPadding
}

fun resolveDensityMetrics(mode: DensityMode): SdkDensityMetrics = when (mode) {
    DensityMode.Compact -> SdkDensityMetrics(controlHeight = 32.dp, cardPadding = 12.dp, gridGap = 8.dp)
    DensityMode.Comfortable -> SdkDensityMetrics(controlHeight = 40.dp, cardPadding = 16.dp, gridGap = 16.dp)
    DensityMode.Spacious -> SdkDensityMetrics(controlHeight = 48.dp, cardPadding = 24.dp, gridGap = 20.dp)
}

val LocalSdkDensity = staticCompositionLocalOf { resolveDensityMetrics(DensityMode.Comfortable) }

object SdkTypography {
    val Display = TextStyle(fontSize = 36.sp, lineHeight = 40.sp, fontWeight = FontWeight.Bold, letterSpacing = (-1.08).sp)
    val H1 = TextStyle(fontSize = 24.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.53).sp)
    val H2 = TextStyle(fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.27).sp)
    val Body = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal, letterSpacing = (-0.07).sp)
    val Label = TextStyle(fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.sp)
    val Caption = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal, letterSpacing = 0.12.sp)
    val Overline = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.66.sp)

    /** Real-time tabular metrics preventing horizontal digit jitter */
    val Metric = TextStyle(
        fontSize = 28.sp,
        lineHeight = 32.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.56).sp,
        fontFeatureSettings = "tnum"
    )
}
