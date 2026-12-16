// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { ExecutionContext } from "@lexsank/core-kernel";
import type { SpanRecorder, TelemetrySpan } from "@lexsank/core-telemetry";
import type { SqlExecutionResult, SqlExecutor, SqlTransactionSession } from "./dialect.js";

function classifySqlVerb(sql: string): string {
  const firstWord = sql.trimStart().split(/\s+/, 1)[0]?.toUpperCase() ?? "UNKNOWN";
  switch (firstWord) {
    case "SELECT":
    case "WITH":
      return "SELECT";
    case "INSERT":
      return "INSERT";
    case "UPDATE":
      return "UPDATE";
    case "DELETE":
      return "DELETE";
    case "CREATE":
    case "ALTER":
    case "DROP":
      return "DDL";
    default:
      return "OTHER";
  }
}

export function withSqlTelemetry(
  inner: SqlExecutor,
  recorder: SpanRecorder,
  getContext: () => ExecutionContext,
  onSpan?: (span: TelemetrySpan) => void
): SqlExecutor {
  const emitIfCaptured = (
    res: ReturnType<SpanRecorder["finishSpan"]>
  ): void => {
    if (onSpan && res.ok && res.value !== null) {
      onSpan(res.value);
    }
  };

  const wrapSession = (session: SqlTransactionSession, inTx: boolean): SqlTransactionSession => ({
    dialect: session.dialect,

    async query<TRow extends Record<string, unknown>>(
      sql: string,
      params: readonly unknown[],
      signal?: AbortSignal
    ): Promise<readonly TRow[]> {
      const ctx = getContext();
      const verb = classifySqlVerb(sql);
      const spanRes = recorder.startSpan(`db:${session.dialect}:query:${verb.toLowerCase()}`, ctx);

      try {
        const rows = await session.query<TRow>(sql, params, signal);
        if (spanRes.ok) {
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": session.dialect,
              "db.operation": verb,
              "db.in_transaction": inTx,
              "db.param_count": params.length,
              "db.row_count": rows.length,
              "db.status": "ok"
            })
          );
        }
        return rows;
      } catch (error) {
        if (spanRes.ok) {
          const errCode =
            typeof error === "object" && error !== null && "code" in error
              ? String((error as { code: unknown }).code)
              : "UNKNOWN_ERROR";
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": session.dialect,
              "db.operation": verb,
              "db.in_transaction": inTx,
              "db.status": "error",
              "error.code": errCode
            })
          );
        }
        throw error;
      }
    },

    async execute(
      sql: string,
      params: readonly unknown[],
      signal?: AbortSignal
    ): Promise<SqlExecutionResult> {
      const ctx = getContext();
      const verb = classifySqlVerb(sql);
      const spanRes = recorder.startSpan(`db:${session.dialect}:exec:${verb.toLowerCase()}`, ctx);

      try {
        const res = await session.execute(sql, params, signal);
        if (spanRes.ok) {
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": session.dialect,
              "db.operation": verb,
              "db.in_transaction": inTx,
              "db.param_count": params.length,
              "db.affected_rows": res.affectedRows,
              "db.status": "ok"
            })
          );
        }
        return res;
      } catch (error) {
        if (spanRes.ok) {
          const errCode =
            typeof error === "object" && error !== null && "code" in error
              ? String((error as { code: unknown }).code)
              : "UNKNOWN_ERROR";
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": session.dialect,
              "db.operation": verb,
              "db.in_transaction": inTx,
              "db.status": "error",
              "error.code": errCode
            })
          );
        }
        throw error;
      }
    }
  });

  return {
    ...wrapSession(inner, false),
    async inTransaction<T>(
      work: (tx: SqlTransactionSession) => Promise<T>,
      signal?: AbortSignal
    ): Promise<T> {
      const ctx = getContext();
      const spanRes = recorder.startSpan(`db:${inner.dialect}:transaction`, ctx);
      try {
        const result = await inner.inTransaction(
          (tx) => work(wrapSession(tx, true)),
          signal
        );
        if (spanRes.ok) {
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": inner.dialect,
              "db.status": "committed"
            })
          );
        }
        return result;
      } catch (error) {
        if (spanRes.ok) {
          emitIfCaptured(
            recorder.finishSpan(spanRes.value, {
              "db.system": inner.dialect,
              "db.status": "rolled_back"
            })
          );
        }
        throw error;
      }
    }
  };
}
