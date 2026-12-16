// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.bridge

import android.content.Context
import android.util.TypedValue
import androidx.annotation.AttrRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

/**
 * Strangler Fig interoperability bridge: resolves colors from a legacy Android XML theme
 * during screen-by-screen migration toward GeneratedTokens.kt without duplicating sources of truth.
 */
@Composable
fun rememberLegacyXmlColor(@AttrRes attrResId: Int, fallback: Color): Color {
    val context: Context = LocalContext.current
    return remember(context, attrResId) {
        val typedValue = TypedValue()
        val resolved = context.theme.resolveAttribute(attrResId, typedValue, true)
        if (resolved && typedValue.type in TypedValue.TYPE_FIRST_COLOR_INT..TypedValue.TYPE_LAST_COLOR_INT) {
            Color(typedValue.data)
        } else {
            fallback
        }
    }
}
