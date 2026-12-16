---
name: sdk-perf-audit
description: Audita rendimiento a 120 FPS, perfiles high/balanced/low y contención de GPU en Web y Android para LEXSANK_SDK.
---

<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Workflow: Auditoría de Rendimiento 120 FPS y GPU

Audita los cambios recientes aplicando estos criterios:

1. **Revisión de rutas críticas de animación:**
   - Verifica que las animaciones y transiciones utilicen propiedades aceleradas por compositor (`transform`, `opacity` en Web; `graphicsLayer`, `offset { ... }` y `drawWithCache` en Android) y no disparen *layout thrashing* ni recomposiciones masivas por *frame*.
   - Confirma que no existan bucles `requestAnimationFrame` o `LaunchedEffect` activos sin limpieza en `dispose()` / `onDispose` / `SubscriptionScope`.

2. **Revisión de perfiles `high`, `balanced` y `low`:**
   - Comprueba que `[data-sdk-performance="low"]` desactive `backdrop-filter: none` (`0.dp`), micro-ruido (`.sdk-material-grain` sin `background-image`) y sombras difusas multicapa.
   - Comprueba que `balanced` y `low` reduzcan o suspendan `blur` y efectos secundarios durante el *scroll* o *fling*.
   - Verifica que cualquier detector de rendimiento use ventana deslizante + percentil `p95` + histéresis con *cooldown* para evitar cambios bruscos (*flapping*).

3. **Validación de compilación, tipos y benchmarks:**
   - Ejecuta `npm run typecheck`, `npm run build` y `npm --workspace=@lexsank/tooling-benchmarks run test` (incluye V8 `--expose-gc` Zero-Leak Gate y presupuesto `<= 2.5ms` P95 a 120Hz).
   - Resume cualquier cuello de botella detectado indicando archivo, causa probable y corrección concreta.
