---
name: crear-modulo-sdk
description: Crea o actualiza un paquete en LEXSANK_SDK v0.2.0 respetando tsconfig composite, contratos de Nivel 0 y verificación incremental con tsc -b.
---

# Procedimiento para materializar un paquete de LEXSANK_SDK

1. Verificar la capa destino (`packages/level-0/` o `packages/level-1/`).
2. Crear `package.json` con `"type": "module"`, `"exports"` apuntando a `./dist/index.js` y `./dist/index.d.ts`, y dependencias estrictamente permitidas.
3. Configurar `tsconfig.json` heredando de `../../../tsconfig.base.json` con `"composite": true`.
4. Implementar `src/index.ts` usando `Result<T, E>`, `ExecutionContext`, `ClockProvider` y `redactObject`.
5. Ejecutar `npm run typecheck` y `npm run build` para validar referencias entre paquetes.
