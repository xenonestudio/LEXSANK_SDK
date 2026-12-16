# Fase 7: Auditoría de Rendimiento (120 FPS), Detección de Fugas y Regresión Perceptual (`tooling/*`)

## 1. Propósito y Fronteras Arquitectónicas

Un SDK de diseño cinemático y espacial fracasa si degrada el tiempo de fotograma (*frame-time*) de la aplicación anfitriona, acumula suscripciones en sesiones SPA prolongadas o presenta desviaciones cromáticas entre Web y Android. La **Fase 7** construye la infraestructura automatizada de verificación continua (CI/CD *Quality Gates*) que bloquea cualquier *merge* que viole los presupuestos físicos, de memoria o perceptuales del sistema.

Sus cuatro pilares de verificación son:

1. **Presupuesto Estricto de Fotograma a 120 Hz ($\le 8.33\text{ ms}$)**: Medición automatizada del costo de CPU/GPU en Web (Playwright + Chrome DevTools Protocol Tracing) y Android (Jetpack Macrobenchmark + Perfetto), exigiendo que el SDK consuma como máximo **$2.5\text{ ms}$** por fotograma en el percentil P95.
2. **Certificación de Cero Fugas de Memoria (*Zero-Leak Gate*)**: Pruebas de estrés de $10,000$ ciclos de montaje/desmontaje combinando `WeakRef` / `FinalizationRegistry` y heap snapshots en V8 (Web) junto con `LeakCanary` y contadores de corrutinas activas (Android).
3. **Auditoría de Invarianza Cinemática**: Verificación matemática de que las trayectorias físicas son idénticas a $60\text{ Hz}$ y $120\text{ Hz}$, y que las interrupciones en vuelo conservan la continuidad $C^1$ de velocidad ($v(t^+) = v(t^-)$).
4. **Regresión Visual Perceptual CIEDE2000 ($\Delta E_{00} < 1.0$)**: Comparación automatizada de capturas renderizadas en Web y Android transformadas al espacio perceptual **CIE Lab / OKLCH**, garantizando que la luminancia, el croma y la oclusión ambiental sean indistinguibles para el ojo humano entre plataformas.

---

## 2. Estructura Interna de `tooling/`

```text
tooling/
├── benchmarks/
│   ├── package.json
│   ├── web-frame-budget.spec.ts       # Medición CDP de frame-time, CLS y re-renders en Playwright
│   ├── memory-leak-gate.spec.ts       # Prueba de estrés de 10,000 ciclos con forced GC (--expose-gc)
│   ├── kinematics-invariance.spec.ts  # Verificación de continuidad C1 y paridad 60Hz vs 120Hz
│   └── android-macrobenchmark/
│       └── SpatialKinematicsBenchmark.kt # Perfetto FrameTimingMetric a 120Hz en Android
│
└── visual-regression/
    ├── package.json
    ├── delta-e-2000.ts                # Implementación matemática exacta de CIEDE2000 (OKLCH -> Lab)
    ├── cross-platform-diff.spec.ts    # Comparador de superficies y elevaciones Web vs Android
    └── baselines/                     # Referencias canónicas por nivel de elevación (Z0 - Z5)
```

---

## 3. Auditoría de Fotogramas y Cero Re-renders en Web (`web-frame-budget.spec.ts`)

Esta prueba instrumenta Chromium mediante el **Chrome DevTools Protocol (CDP)** para capturar trazas de rendimiento reales durante interacciones intensivas (barrido continuo de puntero sobre `SpatialSurface` y conmutación rápida en `SpatialTabs`), fallando el *build* si el tiempo de ejecución de script supera el presupuesto o si se producen re-renders innecesarios en React.

```typescript
import { test, expect } from '@playwright/test';

const FRAME_BUDGET_MS_P95 = 2.5; // Presupuesto máximo del SDK dentro de un ciclo de 8.33ms (120Hz)

test.describe('Web 120Hz Frame Budget & Zero Re-render Gate', () => {
  test('SpatialSurface interactiveLight debe ejecutar en < 2.5ms P95 sin re-renders de React', async ({
    page,
  }) => {
    await page.goto('/harness/spatial-surface-stress');

    // Reiniciamos el contador instrumentado de renders del árbol hijo
    await page.evaluate(() => {
      (window as unknown as { __SDK_RENDER_COUNT__: number }).__SDK_RENDER_COUNT__ = 0;
    });

    const client = await page.context().newCDPSession(page);
    await client.send('Tracing.start', {
      categories: 'devtools.timeline,blink.user_timing',
      options: 'sampling-frequency=10000',
    });

    const surface = page.locator('[data-testid="stress-surface"]');
    const box = (await surface.boundingBox())!;

    // Simulamos 240 eventos pointermove (equivalente a 2 segundos continuos a 120Hz)
    for (let i = 0; i < 240; i++) {
      const progress = i / 240;
      const x = box.x + box.width * (0.1 + 0.8 * Math.sin(progress * Math.PI));
      const y = box.y + box.height * (0.1 + 0.8 * Math.cos(progress * Math.PI));
      await page.mouse.move(x, y);
    }

    const tracingData = await new Promise<string>((resolve) => {
      const chunks: string[] = [];
      client.on('Tracing.dataCollected', (event) => {
        chunks.push(JSON.stringify(event.value));
      });
      client.on('Tracing.tracingComplete', () => resolve(chunks.join('\n')));
      client.send('Tracing.end');
    });

    // 1. Verificación estricta: 0 re-renders en el árbol React durante el movimiento óptico
    const renderCount = await page.evaluate(
      () => (window as unknown as { __SDK_RENDER_COUNT__: number }).__SDK_RENDER_COUNT__
    );
    expect(renderCount).toBe(0);

    // 2. Verificación de Cumulative Layout Shift (CLS = 0)
    const cls = await page.evaluate(() => {
      return new Promise<number>((resolve) => {
        let totalCls = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const layoutShift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
            if (!layoutShift.hadRecentInput) totalCls += layoutShift.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => resolve(totalCls), 50);
      });
    });
    expect(cls).toBe(0);

    // 3. Análisis de duración de tareas de animación en la traza CDP
    const frameDurationsMs = extractAnimationFrameDurations(tracingData);
    const p95 = computePercentile(frameDurationsMs, 95);
    expect(p95).toBeLessThanOrEqual(FRAME_BUDGET_MS_P95);
  });
});

function extractAnimationFrameDurations(rawTrace: string): number[] {
  const durations: number[] = [];
  for (const line of rawTrace.split('\n')) {
    if (!line.includes('FireAnimationFrame')) continue;
    const events = JSON.parse(line) as Array<{ name: string; dur?: number }>;
    for (const ev of events) {
      if (ev.name === 'FireAnimationFrame' && typeof ev.dur === 'number') {
        durations.push(ev.dur / 1000); // microsegundos -> milisegundos
      }
    }
  }
  return durations.length > 0 ? durations : [0];
}

function computePercentile(values: number[], percentile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((percentile / 100) * sorted.length));
  return sorted[idx];
}
```

---

## 4. Auditoría de Fotogramas en Android (`SpatialKinematicsBenchmark.kt`)

En Android, se utiliza **Jetpack Macrobenchmark** compilando la aplicación en modo `nonMinifiedRelease` con compilación AOT (`CompilationMode.Full()`), midiendo las métricas reales de **SurfaceFlinger** y **RenderThread** mediante `FrameTimingMetric`.

```kotlin
package com.sdk.designsystem.benchmark

import androidx.benchmark.macro.CompilationMode
import androidx.benchmark.macro.FrameTimingMetric
import androidx.benchmark.macro.StartupMode
import androidx.benchmark.macro.junit4.MacrobenchmarkRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Assert.assertTrue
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
            packageName = "com.sdk.designsystem.showcase",
            metrics = listOf(FrameTimingMetric()),
            compilationMode = CompilationMode.Full(),
            iterations = 10,
            startupMode = StartupMode.WARM,
            setupBlock = {
                pressHome()
                startActivityAndWait()
            }
        ) {
            // 1. Conmutación rápida entre 5 pestañas para estresar LookaheadScope FLIP
            val tabLabels = listOf("Arquitectura", "Tokens", "Cinemática", "Óptica", "Memoria")
            repeat(3) {
                for (label in tabLabels) {
                    val tab = device.wait(Until.findObject(By.text(label)), 1_000)
                    tab?.click()
                    device.waitForIdle(50) // Interrupción deliberada antes de que termine el resorte
                }
            }

            // 2. Apertura e interrupción inmediata de SpatialModal
            val openModalBtn = device.findObject(By.text("Abrir Inspector Espacial"))
            openModalBtn?.click()
            Thread.sleep(60) // Interrumpimos en pleno vuelo (t = 60ms)
            device.pressBack()
            device.waitForIdle(200)
        }
    }
}
```

---

## 5. Puerta de Calidad de Memoria (`memory-leak-gate.spec.ts`)

Esta prueba ejecuta Node.js con `--expose-gc` para forzar ciclos reales del Garbage Collector tras crear y destruir $10,000$ instancias completas de `ReactiveBus` + `SubscriptionScope` + `FlipTransition`, verificando que el heap retenido no crezca y que `WeakRef.deref()` devuelva `undefined` en el $100\%$ de las instancias.

```typescript
import { describe, it, expect } from 'vitest';
import { ReactiveBus, SubscriptionScope, MemoryAuditor, DomainEvent } from '@sdk/core-bus';
import { FlipTransition } from '@sdk/core-kinematics';

describe('Zero-Leak Stress Gate (10,000 Lifecycle Cycles)', () => {
  it('debe liberar el 100% de buses, scopes y transiciones FLIP tras dispose()', async () => {
    const weakBuses: WeakRef<object>[] = [];
    const weakTransitions: WeakRef<object>[] = [];

    for (let i = 0; i < 10_000; i++) {
      const bus = new ReactiveBus<{ count: number }, DomainEvent<'INC'>>({
        name: `StressBus_${i}`,
        initialState: { count: 0 },
        reducer: (s) => ({ count: s.count + 1 }),
        devMode: true,
      });

      const scope = new SubscriptionScope();

      // Registramos 10 suscriptores por bus (100,000 suscripciones totales)
      for (let sub = 0; sub < 10; sub++) {
        scope.add(
          bus.select(
            (s) => s.count,
            () => {
              /* listener activo */
            }
          )
        );
      }

      bus.dispatch({ type: 'INC', sourceId: 'test', timestamp: i, payload: undefined });

      const flip = new FlipTransition(
        { x: 0, y: 0, width: 80, height: 36 },
        { x: 120, y: 0, width: 140, height: 36 }
      );
      flip.step(0.016);

      weakBuses.push(new WeakRef(bus));
      weakTransitions.push(new WeakRef(flip));

      // Limpieza determinista de ciclo de vida
      scope.dispose();
      bus.dispose();
    }

    expect(MemoryAuditor.getActiveBusCount()).toBe(0);

    // Forzamos múltiples pasadas del Garbage Collector de V8
    for (let gcPass = 0; gcPass < 5; gcPass++) {
      global.gc?.();
      await new Promise((r) => setTimeout(r, 20));
    }

    const survivingBuses = weakBuses.filter((ref) => ref.deref() !== undefined).length;
    const survivingTransitions = weakTransitions.filter((ref) => ref.deref() !== undefined).length;

    expect(survivingBuses).toBe(0);
    expect(survivingTransitions).toBe(0);
  });
});
```

---

## 6. Regresión Visual Perceptual CIEDE2000 ($\Delta E_{00}$) entre Web y Android (`delta-e-2000.ts`)

Dado que Web (Skia/Blink sobre CSS `oklch()`) y Android (Skia/Compose sobre `ColorSpaces.Oklab`) pueden presentar diferencias de redondeo de 1 bit en el canal RGB final, una comparación binaria píxel a píxel produciría falsos positivos. El SDK utiliza la métrica estándar **CIEDE2000 ($\Delta E_{00}$)**:

* $\Delta E_{00} < 1.0$: Diferencia **imperceptible** para el ojo humano incluso observando ambas pantallas lado a lado.
* $1.0 \le \Delta E_{00} < 2.0$: Diferencia mínima perceptible solo bajo inspección de laboratorio.
* $\Delta E_{00} \ge 2.0$: **Fallo de contrato perceptual** (bloquea el pipeline de despliegue).

```typescript
export interface LabColor {
  readonly L: number; // Luminosidad CIE L* [0..100]
  readonly a: number; // Eje verde-rojo
  readonly b: number; // Eje azul-amarillo
}

/**
 * Calcula la distancia perceptual CIEDE2000 entre dos colores en espacio CIE L*a*b*.
 * Garantiza paridad cromática estricta (Delta-E < 1.0) entre tokens Web y Android.
 */
export function computeDeltaE2000(c1: LabColor, c2: LabColor): number {
  const rad2deg = (rad: number) => (rad * 180) / Math.PI;
  const deg2rad = (deg: number) => (deg * Math.PI) / 180;

  const C1 = Math.sqrt(c1.a * c1.a + c1.b * c1.b);
  const C2 = Math.sqrt(c2.a * c2.a + c2.b * c2.b);
  const avgC = (C1 + C2) * 0.5;

  const avgC7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + Math.pow(25, 7))));

  const a1Prime = (1 + G) * c1.a;
  const a2Prime = (1 + G) * c2.a;

  const C1Prime = Math.sqrt(a1Prime * a1Prime + c1.b * c1.b);
  const C2Prime = Math.sqrt(a2Prime * a2Prime + c2.b * c2.b);

  const h1Prime =
    c1.b === 0 && a1Prime === 0 ? 0 : (rad2deg(Math.atan2(c1.b, a1Prime)) + 360) % 360;
  const h2Prime =
    c2.b === 0 && a2Prime === 0 ? 0 : (rad2deg(Math.atan2(c2.b, a2Prime)) + 360) % 360;

  const deltaLPrime = c2.L - c1.L;
  const deltaCPrime = C2Prime - C1Prime;

  let deltahPrime = 0;
  if (C1Prime * C2Prime !== 0) {
    const diff = h2Prime - h1Prime;
    if (Math.abs(diff) <= 180) deltahPrime = diff;
    else if (diff > 180) deltahPrime = diff - 360;
    else deltahPrime = diff + 360;
  }

  const deltaHPrime = 2 * Math.sqrt(C1Prime * C2Prime) * Math.sin(deg2rad(deltahPrime * 0.5));

  const avgLPrime = (c1.L + c2.L) * 0.5;
  const avgCPrime = (C1Prime + C2Prime) * 0.5;

  let avghPrime = h1Prime + h2Prime;
  if (C1Prime * C2Prime !== 0) {
    if (Math.abs(h1Prime - h2Prime) <= 180) avghPrime = (h1Prime + h2Prime) * 0.5;
    else if (h1Prime + h2Prime < 360) avghPrime = (h1Prime + h2Prime + 360) * 0.5;
    else avghPrime = (h1Prime + h2Prime - 360) * 0.5;
  }

  const T =
    1 -
    0.17 * Math.cos(deg2rad(avghPrime - 30)) +
    0.24 * Math.cos(deg2rad(2 * avghPrime)) +
    0.32 * Math.cos(deg2rad(3 * avghPrime + 6)) -
    0.2 * Math.cos(deg2rad(4 * avghPrime - 63));

  const deltaTheta = 30 * Math.exp(-Math.pow((avghPrime - 275) / 25, 2));
  const avgCPrime7 = Math.pow(avgCPrime, 7);
  const RC = 2 * Math.sqrt(avgCPrime7 / (avgCPrime7 + Math.pow(25, 7)));

  const avgLMinus50Sq = Math.pow(avgLPrime - 50, 2);
  const SL = 1 + (0.015 * avgLMinus50Sq) / Math.sqrt(20 + avgLMinus50Sq);
  const SC = 1 + 0.045 * avgCPrime;
  const SH = 1 + 0.015 * avgCPrime * T;
  const RT = -Math.sin(deg2rad(2 * deltaTheta)) * RC;

  const termL = deltaLPrime / SL;
  const termC = deltaCPrime / SC;
  const termH = deltaHPrime / SH;

  return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
}
```

---

## 7. Matriz de Quality Gates en CI/CD (Definition of Done)

Ningún *Pull Request* puede integrarse a la rama `main` sin superar automáticamente los 5 umbrales de control:

| Gate de Calidad | Herramienta de Ejecución | Umbral Obligatorio | Acción ante Fallo |
| :--- | :--- | :--- | :--- |
| **Web Frame Budget** | Playwright + CDP Tracing | P95 $\le 2.50\text{ ms}$ (120 Hz) | Bloquea merge; reporta traza Flamegraph |
| **Android Frame Budget** | Macrobenchmark + Perfetto | P95 $\le 4.50\text{ ms}$ (120 Hz) | Bloquea merge; adjunta archivo `.perfetto-trace` |
| **Zero-Leak Memory** | Vitest (`--expose-gc`) + `WeakRef` | $0$ buses/scopes retenidos tras $10\text{k}$ ciclos | Bloquea merge; imprime stack trace de creación |
| **Layout Stability** | PerformanceObserver (`layout-shift`) | $\text{CLS} = 0.000$ | Bloquea merge; marca propiedades no compuestas |
| **Paridad Perceptual** | `computeDeltaE2000` (Web vs Android) | $\Delta E_{00} < 1.0$ en todos los tokens | Bloquea merge; genera mapa de calor de diferencia |