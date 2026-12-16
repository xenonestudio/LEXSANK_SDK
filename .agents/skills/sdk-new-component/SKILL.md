---
name: sdk-new-component
description: Crea un componente nuevo de LEXSANK_SDK respetando core-*, tokens OKLCH, Web (Tailwind v4) y Android (Compose).
---

<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Workflow: Crear Nuevo Componente del SDK

Sigue estos pasos en orden exacto sin omitir verificaciones:

1. **Definir tokens y contrato visual (`packages/core-tokens`):**
   - Revisa `packages/core-tokens/tokens.resolver.json`, `primitives/*.tokens.json` y `semantic/surfaces.tokens.json`.
   - Añade únicamente los tokens OKLCH, radios concéntricos o parámetros de resorte (`stiffness`, `damping`, `mass`) necesarios.
   - Ejecuta `npm run tokens:build` y confirma que `packages/core-tokens/dist/tokens.generated.css` y `packages/core-tokens/dist/DesignTokens.kt` (sincronizado a `packages/platform-android/.../tokens/GeneratedTokens.kt`) se actualizan sin errores.

2. **Implementar lógica agnóstica (`packages/core-*`):**
   - Si el componente requiere máquina de estados, foco o coordinación de eventos, implementa la lógica pura en TypeScript dentro de `packages/core-bus`, `packages/core-kinematics` o `packages/core-a11y` sin depender de `window`, `document`, React ni Android.
   - Mantén archivos modulares (< 250 líneas) y tipado estricto (`strict: true`, cero `any`).

3. **Implementar renderer Web (`packages/platform-web`):**
   - Usa tokens OKLCH y utilidades de Tailwind v4 (`--color-surface-*`, `--sdk-*`, `sdk-surface-*`, `data-sdk-performance`).
   - Respeta `prefers-reduced-motion`, eventos IME (`isComposing`), limpieza táctil (`pointerup`/`pointercancel`) y degradación en perfiles `balanced` y `low`.
   - Evita disparar re-renders del árbol React por animaciones o seguimiento continuo del cursor (`requestAnimationFrame` + CSSOM).

4. **Implementar renderer Android (`packages/platform-android`):**
   - Usa `SdkDesignTokens` generados en `GeneratedTokens.kt` y `LocalSdkDensity`.
   - Adapta `blur`, sombras y ruido según perfil de rendimiento (`HIGH`, `BALANCED`, `LOW`) y estado de scroll.
   - Mantén composables limpios con lectura diferida en `graphicsLayer` / `drawWithCache` y áreas táctiles mínimas de `48dp x 48dp`.

5. **Puerta de verificación (*Quality Gate*):**
   - Ejecuta `npm run build`, `npm run typecheck`, `npm test` y `npm run release:check` en la raíz del monorepo.
   - Verifica que no se hayan editado a mano archivos en `dist/`.
