// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem

import com.lexsank.sdk.designsystem.components.tabs.SelectTabEvent
import com.lexsank.sdk.designsystem.components.tabs.TabsState
import com.lexsank.sdk.designsystem.runtime.AndroidReactiveBus
import com.lexsank.sdk.designsystem.runtime.AndroidSubscriptionScope
import com.lexsank.sdk.designsystem.spatial.ElevationLevel
import com.lexsank.sdk.designsystem.spatial.resolveSpatialSpec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpatialTabsFlipTest {

    @Test
    fun reactiveBusUpdatesSelectedTabAndIgnoresPostDisposeEvents() {
        val bus = AndroidReactiveBus(
            busId = "TabsTest",
            initialState = TabsState(selectedId = "overview")
        ) { state, event: SelectTabEvent ->
            state.copy(selectedId = event.tabId)
        }

        bus.dispatch(SelectTabEvent(tabId = "metrics"))
        assertEquals("metrics", bus.getSnapshot().selectedId)

        bus.dispose()
        assertTrue(bus.disposed)

        bus.dispatch(SelectTabEvent(tabId = "tokens"))
        assertEquals("metrics", bus.getSnapshot().selectedId)
    }

    @Test
    fun subscriptionScopeDisposesResourcesInLifoOrder() {
        val order = mutableListOf<Int>()
        val scope = AndroidSubscriptionScope()
        scope.add { order.add(1) }
        scope.add { order.add(2) }
        scope.add { order.add(3) }

        scope.dispose()
        assertTrue(scope.disposed)
        assertEquals(listOf(3, 2, 1), order)
    }

    @Test
    fun elevationLevelsScaleMonotonicallyFromCanvasToTop() {
        val canvas = resolveSpatialSpec(ElevationLevel.Canvas)
        val raised = resolveSpatialSpec(ElevationLevel.Raised)
        val overlay = resolveSpatialSpec(ElevationLevel.Overlay)
        val top = resolveSpatialSpec(ElevationLevel.Top)

        assertTrue(top.token.elevation > overlay.token.elevation)
        assertTrue(overlay.token.elevation > raised.token.elevation)
        assertTrue(raised.token.elevation > canvas.token.elevation)
    }
}
