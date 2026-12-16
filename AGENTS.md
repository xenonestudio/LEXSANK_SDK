<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Reglas de Arquitectura — LEXSANK_SDK v0.2.0

- **Identidad y firma:** Mantener la firma discreta `// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz` en los archivos fuente del SDK.
- **Aislamiento de capas:**
  - `packages/level-0/*` tiene **cero dependencias externas** y jamás importa paquetes de `packages/level-1/*`.
  - `packages/level-1/*` solo importa primitivas de `level-0` y nunca crea dependencias circulares entre paquetes de `level-1`.
- **Contratos obligatorios:**
  - Toda operación falible retorna `Result<T, E>` (`ok` / `err`) sin lanzar excepciones no controladas.
  - Todo flujo asíncrono recibe `ExecutionContext` (`tenantId`, `correlationId`, `causationId?`, `actorId?`, `signal?`) y respeta `AbortSignal`.
  - Todo `EventEnvelope` se crea exclusivamente con `createEventEnvelope` y sanitiza payloads con `redactObject`.
- **Seguridad y determinismo:**
  - Usar `canonicalJson` y `canonicalEquals` para claves de caché, hashes y comparación estructural.
  - Usar `timingSafeEqualHex` / `timingSafeEqualBytes` para comparar firmas, tokens o secretos.
  - Prohibido usar `Date.now()` o `new Date()` directamente; inyectar siempre `ClockProvider`.
