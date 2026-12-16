// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export {
  bindPlaceholders,
  PERSISTENCE_DDL,
  PersistenceAdapterError,
  type SqlDialect,
  type SqlExecutionResult,
  type SqlExecutor,
  type SqlTransactionSession
} from "./dialect.js";

export {
  normalizeDriverError,
  type NormalizedSqlErrorCode
} from "./driver-errors.js";

export {
  configureSqlitePragmas,
  createMysqlExecutor,
  createNodeSqliteExecutor,
  createPostgresExecutor,
  type MysqlConnectionLike,
  type MysqlPoolLike,
  type MysqlRunnerLike,
  type NodeSqliteDatabaseLike,
  type NodeSqliteStatementLike,
  type PgClientLike,
  type PgPoolLike
} from "./drivers.js";

export {
  SqlMigrationRunner,
  type AppliedMigrationReport,
  type SqlMigrationDefinition
} from "./migrations.js";

export { SqlIdempotencyRepository } from "./idempotency-repo.js";

export {
  SqlOutboxRepository,
  type OutboxRecordStatus,
  type PersistedOutboxRecord
} from "./outbox-repo.js";

export {
  DatabaseOrchestrator,
  type IdempotentCommandOptions,
  type MaintenanceSummary,
  type TransactionalWorkContext
} from "./orchestrator.js";

export {
  OutboxWorker,
  type OutboxBatchStats,
  type OutboxTransport,
  type OutboxWorkerOptions
} from "./outbox-worker.js";

export { withSqlTelemetry } from "./telemetry-decorator.js";

export {
  checkPersistenceHealth,
  type PersistenceHealthReport
} from "./health.js";
