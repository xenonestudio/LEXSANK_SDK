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

export class SqlIdempotencyRepository {
  public constructor(
    private readonly session: SqlTransactionSession,
    private readonly clock: ClockProvider
  ) {}

  public async get<T>(
    key: string,
    context: ExecutionContext
  ): Promise<Result<T | undefined, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    const cleanKey = key.trim();
    if (!cleanKey) {
      return err(new PersistenceAdapterError("INVALID_IDEMPOTENCY_KEY", "Idempotency key cannot be empty."));
    }

    try {
      const now = this.clock.nowMs();
      const sql = bindPlaceholders(
        this.session.dialect,
        `SELECT response_json, expires_at_ms FROM lexsank_idempotency WHERE tenant_id = ? AND idem_key = ?`
      );
      const rows = await this.session.query<{
        response_json: unknown;
        expires_at_ms: number | string;
      }>(sql, [context.tenantId, cleanKey], context.signal);

      const row = rows[0];
      if (!row) {
        return ok(undefined);
      }

      if (Number(row.expires_at_ms) <= now) {
        // Keep get() strictly read-only (safe on read replicas / RO transactions); cleanup via pruneExpired()
        return ok(undefined);
      }

      const safeReviver = (k: string, v: unknown): unknown =>
        k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v;

      const rawValue =
        typeof row.response_json === "string"
          ? JSON.parse(row.response_json, safeReviver)
          : row.response_json;
      const parsed = redactObject(rawValue) as T;

      return ok(parsed);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "query"));
    }
  }

  public async set<T>(
    key: string,
    value: T,
    ttlMs: number,
    context: ExecutionContext
  ): Promise<Result<void, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    const cleanKey = key.trim();
    if (!cleanKey) {
      return err(new PersistenceAdapterError("INVALID_IDEMPOTENCY_KEY", "Idempotency key cannot be empty."));
    }

    try {
      const expiresAtMs = this.clock.nowMs() + Math.max(1, ttlMs);
      const serialized = canonicalJson(redactObject(value));

      const upsertSql =
        this.session.dialect === "mysql"
          ? `INSERT INTO lexsank_idempotency (tenant_id, idem_key, response_json, expires_at_ms)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               response_json = VALUES(response_json),
               expires_at_ms = VALUES(expires_at_ms)`
          : `INSERT INTO lexsank_idempotency (tenant_id, idem_key, response_json, expires_at_ms)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (tenant_id, idem_key) DO UPDATE SET
               response_json = excluded.response_json,
               expires_at_ms = excluded.expires_at_ms`;

      await this.session.execute(
        bindPlaceholders(this.session.dialect, upsertSql),
        [context.tenantId, cleanKey, serialized, expiresAtMs],
        context.signal
      );
      return ok(undefined);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async delete(key: string, context: ExecutionContext): Promise<Result<void, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    try {
      const sql = bindPlaceholders(
        this.session.dialect,
        `DELETE FROM lexsank_idempotency WHERE tenant_id = ? AND idem_key = ?`
      );
      await this.session.execute(sql, [context.tenantId, key.trim()], context.signal);
      return ok(undefined);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }

  public async pruneExpired(signal?: AbortSignal): Promise<Result<number, PersistenceAdapterError>> {
    try {
      const now = this.clock.nowMs();
      const sql = bindPlaceholders(
        this.session.dialect,
        `DELETE FROM lexsank_idempotency WHERE expires_at_ms <= ?`
      );
      const res = await this.session.execute(sql, [now], signal);
      return ok(res.affectedRows);
    } catch (error) {
      return err(normalizeDriverError(this.session.dialect, error, "execute"));
    }
  }
}
