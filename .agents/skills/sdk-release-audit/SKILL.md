---
name: sdk-release-audit
description: Ejecuta auditoría previa a release de LEXSANK_SDK (tipos, build, pureza de paquetes, tokens sincronizados y seguridad).
---

<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Workflow: Auditoría Pre-Release del SDK

Ejecuta y verifica los siguientes controles antes de dar por lista la versión:

1. **Sincronización de tokens:**
   - Ejecuta `npm run tokens:build` y comprueba que `tokens.generated.css`, `DesignTokens.kt` y `packages/platform-android/.../tokens/GeneratedTokens.kt` coincidan con `tokens.resolver.json` y superen `tooling/visual-regression` ($\Delta E_{00} < 1.0$).

2. **Compilación, tipado y pruebas del monorepo:**
   - Ejecuta `npm run build`, `npm run typecheck` y `npm test`.
   - Asegura cero errores de TypeScript, 0 fugas tras 10,000 ciclos con `--expose-gc` y 0 re-renders en `<SpatialSurface>`.

3. **Aislamiento, API Lock y seguridad:**
   - Ejecuta `npm run release:check` para verificar 0 importaciones de DOM/React/Android y 0 dependencias externas en `packages/core-*`, 0 sumideros XSS (`dangerouslySetInnerHTML`, `innerHTML`, `eval`), y estabilidad SemVer en `docs/api-surface.lock.json`.
   - Ejecuta `npm audit --audit-level=high` y revisa que no queden secretos, claves API ni datos sensibles expuestos en código o configuraciones.
