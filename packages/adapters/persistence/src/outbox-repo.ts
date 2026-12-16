// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import {
  bindPlaceholders,
  PersistenceAdapterError,
  type SqlTransactionSession
} from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";

export type OutboxRecordStatus =
  | "pending"
  | "processing"
  | "retrying"
  | "delivered"
  | "dead_letter";

export interface PersistedOutboxRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly topic: string;
  readonly payloadJson: string;
  readonly status: OutboxRecordStatus;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly nextAttemptAtMs: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export class SqlOutboxRepository {
  public constructor(
    private readonly session: SqlTransactionSession,
    private readonly clock: ClockProvider
  ) {}

  public async enqueue(
    id: string,
    topic: string,
    payload: unknown,
    context: ExecutionContext
  ): Promise<Result<void, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    try {
      const now = this.clock.nowMs();
      const safeJson = canonicalJson(redactObject(payload));
      const sql = bindPlaceholders(
        this.session.dialect,
        `INSERT INTO lexsank_outbox
         (id, tenant_id, correlation_id, topic, payload_json, status, attempts, last_error, next_attempt_at_ms, created_at_ms, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?, ?)`
      );
      await this.session.execute(
        sql,
        [id, context.tenantId, context.correlationId, topic, safeJson, now, now, now],
        context.signal
      );
      return ok(undefined);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async claimDueBatch(
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly PersistedOutboxRecord[], PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    try {
      const now = this.clock.nowMs();
      const safeLimit = Math.max(1, Math.min(200, limit));

      if (this.session.dialect === "postgres") {
        const pgSql = `
          WITH cte AS (
            SELECT id FROM lexsank_outbox
            WHERE status IN ('pending', 'retrying') AND next_attempt_at_ms <= $1
            ORDER BY next_attempt_at_ms ASC
            LIMIT $2
            FOR UPDATE SKIP LOCKED
          )
          UPDATE lexsank_outbox o
          SET status = 'processing', attempts = o.attempts + 1, updated_at_ms = $1
          FROM cte WHERE o.id = cte.id
          RETURNING o.*;
        `;
        const rows = await this.session.query<Record<string, unknown>>(pgSql, [now, safeLimit], context.signal);
        return ok(rows.map(mapRowToOutboxRecord));
      }

      if (this.session.dialect === "sqlite") {
        const sqliteSql = `
          UPDATE lexsank_outbox
          SET status = 'processing', attempts = attempts + 1, updated_at_ms = ?
          WHERE id IN (
            SELECT id FROM lexsank_outbox
            WHERE status IN ('pending', 'retrying') AND next_attempt_at_ms <= ?
            ORDER BY next_attempt_at_ms ASC
            LIMIT ?
          ) AND status IN ('pending', 'retrying')
          RETURNING *;
        `;
        const rows = await this.session.query<Record<string, unknown>>(
          sqliteSql,
          [now, now, safeLimit],
          context.signal
        );
        return ok(rows.map(mapRowToOutboxRecord));
      }

      // MySQL 8+: lock eligible rows with FOR UPDATE SKIP LOCKED and verify per-row claim
      // so partial contention can never return unclaimed rows or cause double-processing.
      const selectSql = bindPlaceholders(
        this.session.dialect,
        `SELECT * FROM lexsank_outbox
         WHERE status IN ('pending', 'retrying') AND next_attempt_at_ms <= ?
         ORDER BY next_attempt_at_ms ASC LIMIT ?
         FOR UPDATE SKIP LOCKED`
      );
      const candidates = await this.session.query<Record<string, unknown>>(
        selectSql,
        [now, safeLimit],
        context.signal
      );

      if (candidates.length === 0) {
        return ok([]);
      }

      const claimOneSql = bindPlaceholders(
        this.session.dialect,
        "UPDATE lexsank_outbox SET status = 'processing', attempts = attempts + 1, updated_at_ms = ? WHERE id = ? AND status IN ('pending', 'retrying')"
      );
      const claimed: ReturnType<typeof mapRowToOutboxRecord>[] = [];
      for (const row of candidates) {
        const upd = await this.session.execute(claimOneSql, [now, String(row["id"])], context.signal);
        if (upd.affectedRows === 1) {
          claimed.push(
            mapRowToOutboxRecord({
              ...row,
              status: "processing",
              attempts: Number(row["attempts"] ?? 0) + 1,
              updated_at_ms: now
            })
          );
        }
      }

      return ok(claimed);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "query"));
    }
  }

  public async markDelivered(id: string, signal?: AbortSignal): Promise<Result<void, PersistenceAdapterError>> {
    try {
      const now = this.clock.nowMs();
      const sql = bindPlaceholders(
        this.session.dialect,
        `UPDATE lexsank_outbox SET status = 'delivered', last_error = NULL, updated_at_ms = ? WHERE id = ?`
      );
      await this.session.execute(sql, [now, id], signal);
      return ok(undefined);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async markRetryOrDeadLetter(
    id: string,
    attempts: number,
    maxAttempts: number,
    nextAttemptAtMs: number,
    errorMessage: string,
    signal?: AbortSignal
  ): Promise<Result<OutboxRecordStatus, PersistenceAdapterError>> {
    try {
      const now = this.clock.nowMs();
      const nextStatus: OutboxRecordStatus = attempts >= maxAttempts ? "dead_letter" : "retrying";
      const safeError = errorMessage.slice(0, 512);
      const sql = bindPlaceholders(
        this.session.dialect,
        `UPDATE lexsank_outbox
         SET status = ?, last_error = ?, next_attempt_at_ms = ?, updated_at_ms = ?
         WHERE id = ?`
      );
      await this.session.execute(sql, [nextStatus, safeError, nextAttemptAtMs, now, id], signal);
      return ok(nextStatus);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async requeueDeadLetter(id: string, signal?: AbortSignal): Promise<Result<boolean, PersistenceAdapterError>> {
    try {
      const now = this.clock.nowMs();
      const sql = bindPlaceholders(
        this.session.dialect,
        `UPDATE lexsank_outbox
         SET status = 'pending', attempts = 0, next_attempt_at_ms = ?, updated_at_ms = ?
         WHERE id = ? AND status = 'dead_letter'`
      );
      const res = await this.session.execute(sql, [now, now, id], signal);
      return ok(res.affectedRows > 0);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async pruneDelivered(
    olderThanMs: number,
    signal?: AbortSignal
  ): Promise<Result<number, PersistenceAdapterError>> {
    try {
      const cutoff = this.clock.nowMs() - Math.max(0, olderThanMs);
      const sql = bindPlaceholders(
        this.session.dialect,
        `DELETE FROM lexsank_outbox WHERE status = 'delivered' AND updated_at_ms <= ?`
      );
      const res = await this.session.execute(sql, [cutoff], signal);
      return ok(res.affectedRows);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }
}

function mapRowToOutboxRecord(row: Record<string, unknown>): PersistedOutboxRecord {
  const rawPayload = row["payload_json"];
  return {
    id: String(row["id"]),
    tenantId: String(row["tenant_id"]),
    correlationId: String(row["correlation_id"]),
    topic: String(row["topic"]),
    payloadJson: typeof rawPayload === "string" ? rawPayload : canonicalJson(rawPayload),
    status: String(row["status"]) as OutboxRecordStatus,
    attempts: Number(row["attempts"] ?? 0),
    lastError: row["last_error"] == null ? null : String(row["last_error"]),
    nextAttemptAtMs: Number(row["next_attempt_at_ms"] ?? 0),
    createdAtMs: Number(row["created_at_ms"] ?? 0),
    updatedAtMs: Number(row["updated_at_ms"] ?? 0)
  };
}
