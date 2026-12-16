// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.primitives

import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type

/**
 * LIFO modal focus containment box for hardware keyboard / D-Pad / Switch Access.
 */
@Composable
fun FocusTrapBox(
    active: Boolean,
    modifier: Modifier = Modifier,
    returnFocusTo: FocusRequester? = null,
    onEscapeKeyDown: (() -> Unit)? = null,
    content: @Composable BoxScope.() -> Unit
) {
    val trapFocusRequester = remember { FocusRequester() }

    LaunchedEffect(active) {
        if (active) {
            runCatching { trapFocusRequester.requestFocus() }
        }
    }

    DisposableEffect(active, returnFocusTo) {
        onDispose {
            if (active && returnFocusTo != null) {
                runCatching { returnFocusTo.requestFocus() }
            }
        }
    }

    Box(
        modifier = modifier
            .focusGroup()
            .focusRequester(trapFocusRequester)
            .onPreviewKeyEvent { keyEvent ->
                if (active && keyEvent.type == KeyEventType.KeyDown && keyEvent.key == Key.Escape) {
                    onEscapeKeyDown?.invoke()
                    true
                } else {
                    false
                }
            },
        content = content
    )
}
