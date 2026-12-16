// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Deterministic LIFO resource cleanup scope mirroring @lexsank/core-bus SubscriptionScope.
 */
class AndroidSubscriptionScope {
    private val cleanups = ArrayDeque<() -> Unit>()
    private val isDisposed = AtomicBoolean(false)

    val disposed: Boolean
        get() = isDisposed.get()

    fun add(cleanup: () -> Unit) {
        if (isDisposed.get()) {
            cleanup()
            return
        }
        synchronized(cleanups) {
            cleanups.addLast(cleanup)
        }
    }

    fun dispose() {
        if (!isDisposed.compareAndSet(false, true)) return
        val snapshot = synchronized(cleanups) {
            val copy = cleanups.toList()
            cleanups.clear()
            copy
        }
        for (i in snapshot.indices.reversed()) {
            runCatching { snapshot[i].invoke() }
        }
    }
}

@Composable
fun rememberSubscriptionScope(): AndroidSubscriptionScope {
    val scope = remember { AndroidSubscriptionScope() }
    DisposableEffect(scope) {
        onDispose { scope.dispose() }
    }
    return scope
}
