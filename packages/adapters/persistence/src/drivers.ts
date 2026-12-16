// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import {
  PersistenceAdapterError,
  type SqlExecutionResult,
  type SqlExecutor,
  type SqlTransactionSession
} from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new PersistenceAdapterError(
      "SQL_OPERATION_ABORTED",
      "SQL operation aborted by ExecutionContext signal."
    );
  }
}

function buildSavepointName(depth: number): string {
  return `lexsank_sp_${depth}`;
}

/* ============================================================================
 * 1. SQLite Nativo (Node.js 22+ node:sqlite / DatabaseSync)
 * ============================================================================ */
export interface NodeSqliteStatementLike {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

export interface NodeSqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatementLike;
}

export function configureSqlitePragmas(db: NodeSqliteDatabaseLike, busyTimeoutMs = 5000): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`PRAGMA busy_timeout = ${Math.max(100, Math.floor(busyTimeoutMs))};`);
  db.exec("PRAGMA foreign_keys = ON;");
}

export function createNodeSqliteExecutor(
  db: NodeSqliteDatabaseLike,
  options?: { enablePragmas?: boolean }
): SqlExecutor {
  if (options?.enablePragmas !== false) {
    configureSqlitePragmas(db);
  }

  let rootTxQueue: Promise<void> = Promise.resolve();

  const createSession = (depth: number): SqlExecutor => {
    const base: SqlTransactionSession = {
      dialect: "sqlite",
      async query<TRow extends Record<string, unknown>>(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<readonly TRow[]> {
        assertNotAborted(signal);
        try {
          return db.prepare(sql).all(...params) as TRow[];
        } catch (error) {
          throw normalizeDriverError("sqlite", error, "query");
        }
      },
      async execute(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<SqlExecutionResult> {
        assertNotAborted(signal);
        try {
          const res = db.prepare(sql).run(...params);
          return { affectedRows: Number(res.changes) };
        } catch (error) {
          throw normalizeDriverError("sqlite", error, "execute");
        }
      }
    };

    return {
      ...base,
      async inTransaction<T>(
        work: (tx: SqlTransactionSession) => Promise<T>,
        signal?: AbortSignal
      ): Promise<T> {
        assertNotAborted(signal);

        if (depth > 0) {
          const spName = buildSavepointName(depth + 1);
          db.exec(`SAVEPOINT ${spName}`);
          try {
            const nestedResult = await work(createSession(depth + 1));
            assertNotAborted(signal);
            db.exec(`RELEASE SAVEPOINT ${spName}`);
            return nestedResult;
          } catch (error) {
            try {
              db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
              db.exec(`RELEASE SAVEPOINT ${spName}`);
            } catch {
              // Ignorar fallo secundario durante rollback
            }
            throw normalizeDriverError("sqlite", error, "transaction");
          }
        }

        const prev = rootTxQueue;
        let releaseLock!: () => void;
        rootTxQueue = new Promise<void>((resolve) => {
          releaseLock = resolve;
        });

        await prev;
        try {
          assertNotAborted(signal);
          db.exec("BEGIN IMMEDIATE TRANSACTION");
          try {
            const result = await work(createSession(1));
            assertNotAborted(signal);
            db.exec("COMMIT");
            return result;
          } catch (error) {
            try {
              db.exec("ROLLBACK");
            } catch {
              // Ignorar fallo secundario durante rollback
            }
            throw normalizeDriverError("sqlite", error, "transaction");
          }
        } finally {
          releaseLock();
        }
      }
    };
  };

  return createSession(0);
}

/* ============================================================================
 * 2. PostgreSQL (pg Pool / PoolClient)
 * ============================================================================ */
export interface PgClientLike {
  query(
    text: string,
    values?: readonly unknown[]
  ): Promise<{ rows: unknown[]; rowCount: number | null }>;
  release?(err?: Error | boolean): void;
}

export interface PgPoolLike extends PgClientLike {
  connect(): Promise<PgClientLike>;
}

export function createPostgresExecutor(pool: PgPoolLike): SqlExecutor {
  const createSession = (client: PgClientLike, depth: number): SqlExecutor => {
    const base: SqlTransactionSession = {
      dialect: "postgres",
      async query<TRow extends Record<string, unknown>>(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<readonly TRow[]> {
        assertNotAborted(signal);
        try {
          const res = await client.query(sql, params);
          return res.rows as TRow[];
        } catch (error) {
          throw normalizeDriverError("postgres", error, "query");
        }
      },
      async execute(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<SqlExecutionResult> {
        assertNotAborted(signal);
        try {
          const res = await client.query(sql, params);
          return { affectedRows: res.rowCount ?? 0 };
        } catch (error) {
          throw normalizeDriverError("postgres", error, "execute");
        }
      }
    };

    return {
      ...base,
      async inTransaction<T>(
        work: (tx: SqlTransactionSession) => Promise<T>,
        signal?: AbortSignal
      ): Promise<T> {
        assertNotAborted(signal);

        if (depth > 0) {
          const spName = buildSavepointName(depth + 1);
          await client.query(`SAVEPOINT ${spName}`);
          try {
            const nestedResult = await work(createSession(client, depth + 1));
            assertNotAborted(signal);
            await client.query(`RELEASE SAVEPOINT ${spName}`);
            return nestedResult;
          } catch (error) {
            try {
              await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
              await client.query(`RELEASE SAVEPOINT ${spName}`);
            } catch {
              // Ignorar fallo secundario durante rollback
            }
            throw normalizeDriverError("postgres", error, "transaction");
          }
        }

        const dedicatedClient = await pool.connect();
        let failed = false;
        try {
          await dedicatedClient.query("BEGIN");
          const result = await work(createSession(dedicatedClient, 1));
          assertNotAborted(signal);
          await dedicatedClient.query("COMMIT");
          return result;
        } catch (error) {
          failed = true;
          try {
            await dedicatedClient.query("ROLLBACK");
          } catch {
            // Ignorar fallo secundario durante rollback
          }
          throw normalizeDriverError("postgres", error, "transaction");
        } finally {
          dedicatedClient.release?.(failed);
        }
      }
    };
  };

  return createSession(pool, 0);
}

/* ============================================================================
 * 3. MySQL / MariaDB (mysql2/promise Pool / Connection)
 * ============================================================================ */
export interface MysqlRunnerLike {
  execute(sql: string, values?: readonly unknown[]): Promise<[unknown, unknown]>;
}

export interface MysqlConnectionLike extends MysqlRunnerLike {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
}

export interface MysqlPoolLike extends MysqlRunnerLike {
  getConnection(): Promise<MysqlConnectionLike>;
}

export function createMysqlExecutor(pool: MysqlPoolLike): SqlExecutor {
  const createSession = (runner: MysqlRunnerLike, depth: number): SqlExecutor => {
    const base: SqlTransactionSession = {
      dialect: "mysql",
      async query<TRow extends Record<string, unknown>>(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<readonly TRow[]> {
        assertNotAborted(signal);
        try {
          const [rows] = await runner.execute(sql, params);
          return rows as TRow[];
        } catch (error) {
          throw normalizeDriverError("mysql", error, "query");
        }
      },
      async execute(
        sql: string,
        params: readonly unknown[],
        signal?: AbortSignal
      ): Promise<SqlExecutionResult> {
        assertNotAborted(signal);
        try {
          const [header] = await runner.execute(sql, params);
          const affectedRows =
            typeof header === "object" && header !== null && "affectedRows" in header
              ? Number((header as { affectedRows: unknown }).affectedRows)
              : 0;
          return { affectedRows };
        } catch (error) {
          throw normalizeDriverError("mysql", error, "execute");
        }
      }
    };

    return {
      ...base,
      async inTransaction<T>(
        work: (tx: SqlTransactionSession) => Promise<T>,
        signal?: AbortSignal
      ): Promise<T> {
        assertNotAborted(signal);

        if (depth > 0) {
          const spName = buildSavepointName(depth + 1);
          await runner.execute(`SAVEPOINT ${spName}`);
          try {
            const nestedResult = await work(createSession(runner, depth + 1));
            assertNotAborted(signal);
            await runner.execute(`RELEASE SAVEPOINT ${spName}`);
            return nestedResult;
          } catch (error) {
            try {
              await runner.execute(`ROLLBACK TO SAVEPOINT ${spName}`);
              await runner.execute(`RELEASE SAVEPOINT ${spName}`);
            } catch {
              // Ignorar fallo secundario durante rollback
            }
            throw normalizeDriverError("mysql", error, "transaction");
          }
        }

        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const result = await work(createSession(conn, 1));
          assertNotAborted(signal);
          await conn.commit();
          return result;
        } catch (error) {
          try {
            await conn.rollback();
          } catch {
            // Ignorar fallo secundario durante rollback
          }
          throw normalizeDriverError("mysql", error, "transaction");
        } finally {
          conn.release();
        }
      }
    };
  };

  return createSession(pool, 0);
}
