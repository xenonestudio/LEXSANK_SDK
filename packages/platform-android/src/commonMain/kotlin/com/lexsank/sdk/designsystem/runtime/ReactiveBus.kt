// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.util.concurrent.atomic.AtomicBoolean

interface DomainEvent {
    val type: String
    val sourceId: String
    val timestampNanos: Long
}

class AndroidReactiveBus<TState : Any, TEvent : DomainEvent>(
    val busId: String,
    initialState: TState,
    private val reducer: (state: TState, event: TEvent) -> TState
) {
    private val _state = MutableStateFlow(initialState)
    val state: StateFlow<TState> = _state.asStateFlow()

    private val isDisposed = AtomicBoolean(false)

    val disposed: Boolean
        get() = isDisposed.get()

    fun getSnapshot(): TState = _state.value

    fun dispatch(event: TEvent) {
        if (isDisposed.get()) return
        _state.update { current -> reducer(current, event) }
    }

    fun dispose() {
        isDisposed.set(true)
    }
}

/**
 * Subscribes a Composable exclusively to a projected [selector] slice of the bus state.
 * Triggers recomposition only when the projected [TSlice] changes structurally.
 */
@Composable
fun <TState : Any, TEvent : DomainEvent, TSlice> AndroidReactiveBus<TState, TEvent>.collectSlice(
    selector: (TState) -> TSlice
): State<TSlice> {
    val initialSlice = remember(this) { selector(getSnapshot()) }
    val sliceFlow = remember(this, selector) {
        state.map(selector).distinctUntilChanged()
    }
    return sliceFlow.collectAsState(initial = initialSlice)
}

@Composable
fun <TState : Any, TEvent : DomainEvent> rememberManagedBus(
    busId: String,
    initialState: TState,
    reducer: (TState, TEvent) -> TState
): AndroidReactiveBus<TState, TEvent> {
    val bus = remember(busId) {
        AndroidReactiveBus(busId, initialState, reducer)
    }
    DisposableEffect(bus) {
        onDispose { bus.dispose() }
    }
    return bus
}
