<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Etapa 07 — Módulo de Gestión y Orquestación de Base de Datos (`@lexsank/adapter-persistence`)

**Proyecto:** `LEXSANK_SDK` (`c:\www\LEXSANK_SDK`)  
**Paquete:** `@lexsank/adapter-persistence` (`packages/adapters/persistence`)  
**Versión:** `0.2.0`  
**Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

## Fases Materializadas
1. **Fase 1 (`src/dialect.ts`):** `SqlDialect`, `SqlTransactionSession`, `SqlExecutor`, `PersistenceAdapterError`, `bindPlaceholders`, `PERSISTENCE_DDL` (SQLite, PostgreSQL, MySQL).
2. **Fase 2 (`src/drivers.ts`):** `configureSqlitePragmas`, `createNodeSqliteExecutor`, `createPostgresExecutor`, `createMysqlExecutor`.
3. **Fase 3 (`src/repositories.ts`):** `SqlIdempotencyRepository`, `SqlOutboxRepository` (`FOR UPDATE SKIP LOCKED` en Postgres / claiming atómico en SQLite y MySQL).
4. **Fase 4 (`src/orchestrator.ts`):** `DatabaseOrchestrator` (`ensureSchema`, `runAtomic`, `runIdempotentCommand`) y `OutboxWorker` (`processOnce`, `runLoop` con `WebCryptoHmacService`, `computeBackoffMs` y `abortableSleep`).
5. **Fase 5:** Empaquetado ESM (`package.json`, `tsconfig.json`), aislamiento estricto de capas y pruebas automatizadas en `scripts/tests/verify-persistence.mjs`.
