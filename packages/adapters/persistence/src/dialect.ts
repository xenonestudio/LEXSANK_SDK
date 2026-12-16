// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { KernelError } from "@lexsank/core-kernel";

export type SqlDialect = "sqlite" | "postgres" | "mysql";

export interface SqlExecutionResult {
  readonly affectedRows: number;
}

export interface SqlTransactionSession {
  readonly dialect: SqlDialect;
  query<TRow extends Record<string, unknown>>(
    sql: string,
    params: readonly unknown[],
    signal?: AbortSignal
  ): Promise<readonly TRow[]>;
  execute(
    sql: string,
    params: readonly unknown[],
    signal?: AbortSignal
  ): Promise<SqlExecutionResult>;
}

export interface SqlExecutor extends SqlTransactionSession {
  inTransaction<T>(
    work: (tx: SqlTransactionSession) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T>;
}

export class PersistenceAdapterError extends KernelError {
  public readonly causeDetail: unknown;

  public constructor(
    code: string,
    message: string,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode: 500,
      ...(details ? { details } : {})
    });
    this.name = "PersistenceAdapterError";
    this.causeDetail = cause;
  }
}

export function bindPlaceholders(dialect: SqlDialect, sqlWithQuestions: string): string {
  if (dialect !== "postgres") {
    return sqlWithQuestions;
  }
  let index = 0;
  let out = "";
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sqlWithQuestions.length; i++) {
    const ch = sqlWithQuestions[i] ?? "";
    const next = sqlWithQuestions[i + 1] ?? "";

    if (inLineComment) {
      out += ch;
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === "*" && next === "/") {
        out += "/";
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += "'";
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += '"';
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      out += "--";
      i++;
      inLineComment = true;
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "/*";
      i++;
      inBlockComment = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      continue;
    }
    if (ch === "?") {
      out += `$${++index}`;
      continue;
    }
    out += ch;
  }

  return out;
}

export const PERSISTENCE_DDL: Record<SqlDialect, string> = {
  sqlite: `
    CREATE TABLE IF NOT EXISTS lexsank_schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lexsank_idempotency (
      tenant_id TEXT NOT NULL,
      idem_key TEXT NOT NULL,
      response_json TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, idem_key)
    );
    CREATE INDEX IF NOT EXISTS idx_lexsank_idem_exp ON lexsank_idempotency (expires_at_ms);

    CREATE TABLE IF NOT EXISTS lexsank_outbox (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      topic TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_attempt_at_ms INTEGER NOT NULL,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lexsank_outbox_poll ON lexsank_outbox (status, next_attempt_at_ms);
    CREATE INDEX IF NOT EXISTS idx_lexsank_outbox_tenant ON lexsank_outbox (tenant_id, created_at_ms);
  `,

  postgres: `
    CREATE TABLE IF NOT EXISTS lexsank_schema_migrations (
      version INTEGER PRIMARY KEY,
      name VARCHAR(256) NOT NULL,
      applied_at_ms BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lexsank_idempotency (
      tenant_id VARCHAR(128) NOT NULL,
      idem_key VARCHAR(256) NOT NULL,
      response_json JSONB NOT NULL,
      expires_at_ms BIGINT NOT NULL,
      PRIMARY KEY (tenant_id, idem_key)
    );
    CREATE INDEX IF NOT EXISTS idx_lexsank_idem_exp ON lexsank_idempotency (expires_at_ms);

    CREATE TABLE IF NOT EXISTS lexsank_outbox (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL,
      correlation_id VARCHAR(128) NOT NULL,
      topic VARCHAR(256) NOT NULL,
      payload_json JSONB NOT NULL,
      status VARCHAR(32) NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_attempt_at_ms BIGINT NOT NULL,
      created_at_ms BIGINT NOT NULL,
      updated_at_ms BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lexsank_outbox_poll ON lexsank_outbox (status, next_attempt_at_ms);
    CREATE INDEX IF NOT EXISTS idx_lexsank_outbox_tenant ON lexsank_outbox (tenant_id, created_at_ms);
  `,

  mysql: `
    CREATE TABLE IF NOT EXISTS lexsank_schema_migrations (
      version INT PRIMARY KEY,
      name VARCHAR(256) NOT NULL,
      applied_at_ms BIGINT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

    CREATE TABLE IF NOT EXISTS lexsank_idempotency (
      tenant_id VARCHAR(128) NOT NULL,
      idem_key VARCHAR(256) NOT NULL,
      response_json JSON NOT NULL,
      expires_at_ms BIGINT NOT NULL,
      PRIMARY KEY (tenant_id, idem_key),
      INDEX idx_lexsank_idem_exp (expires_at_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

    CREATE TABLE IF NOT EXISTS lexsank_outbox (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL,
      correlation_id VARCHAR(128) NOT NULL,
      topic VARCHAR(256) NOT NULL,
      payload_json JSON NOT NULL,
      status VARCHAR(32) NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      last_error TEXT NULL,
      next_attempt_at_ms BIGINT NOT NULL,
      created_at_ms BIGINT NOT NULL,
      updated_at_ms BIGINT NOT NULL,
      INDEX idx_lexsank_outbox_poll (status, next_attempt_at_ms),
      INDEX idx_lexsank_outbox_tenant (tenant_id, created_at_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `
};
