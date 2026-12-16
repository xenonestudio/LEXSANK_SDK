---
trigger: glob
globs: "packages/level-0/**/*.ts"
description: "Restricciones estrictas para los paquetes fundacionales de Nivel 0 en LEXSANK_SDK."
---

# Reglas de Nivel 0 (`packages/level-0/*`)

1. No añadir dependencias de terceros en `package.json`.
2. Todo recorrido recursivo o estructura en memoria (`LruTtlCache`, `PatternIndex`, `canonicalJson`) debe estar acotado por capacidad (`maxEntries`), tiempo (`ClockProvider`) o detección de ciclos (`WeakSet` / `Set`).
3. En `@lexsank/core-resilience`, `abortableSleep` debe limpiar siempre su `setTimeout` al dispararse `AbortSignal`.
