// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

package com.lexsank.sdk.designsystem.benchmark

import androidx.benchmark.macro.CompilationMode
import androidx.benchmark.macro.FrameTimingMetric
import androidx.benchmark.macro.StartupMode
import androidx.benchmark.macro.junit4.MacrobenchmarkRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SpatialKinematicsBenchmark {

    @get:Rule
    val benchmarkRule = MacrobenchmarkRule()

    @Test
    fun tabsFlipAndModalInterruption120FpsBudget() {
        benchmarkRule.measureRepeated(
            packageName = "com.lexsank.sdk.designsystem.showcase",
            metrics = listOf(FrameTimingMetric()),
            compilationMode = CompilationMode.Full(),
            iterations = 10,
            startupMode = StartupMode.WARM,
            setupBlock = {
                pressHome()
                startActivityAndWait()
            }
        ) {
            // 1. Rapid tab switching to stress LookaheadScope FLIP transitions
            val tabLabels = listOf("Arquitectura", "Tokens", "Cinemática", "Óptica", "Memoria")
            repeat(3) {
                for (label in tabLabels) {
                    val tab = device.wait(Until.findObject(By.text(label)), 1_000)
                    tab?.click()
                    device.waitForIdle(50) // Intentional mid-flight interruption
                }
            }

            // 2. Open and interrupt SpatialModal mid-flight (t = 60ms)
            val openModalBtn = device.findObject(By.text("Abrir Inspector Espacial"))
            openModalBtn?.click()
            Thread.sleep(60)
            device.pressBack()
            device.waitForIdle(200)
        }
    }
}
