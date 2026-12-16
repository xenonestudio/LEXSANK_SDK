// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import {
  bindPlaceholders,
  PERSISTENCE_DDL,
  PersistenceAdapterError,
  type SqlDialect,
  type SqlExecutor
} from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";

export interface SqlMigrationDefinition {
  readonly version: number;
  readonly name: string;
  readonly statementsByDialect: Record<SqlDialect, readonly string[]>;
}

export interface AppliedMigrationReport {
  readonly appliedVersions: readonly number[];
  readonly skippedVersions: readonly number[];
}

export class SqlMigrationRunner {
  public constructor(
    private readonly executor: SqlExecutor,
    private readonly clock: ClockProvider
  ) {}

  public async ensureBaseSchema(signal?: AbortSignal): Promise<Result<void, PersistenceAdapterError>> {
    try {
      const ddl = PERSISTENCE_DDL[this.executor.dialect];
      const statements = ddl
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      await this.executor.inTransaction(async (tx) => {
        for (const stmt of statements) {
          await tx.execute(stmt, [], signal);
        }
      }, signal);

      return ok(undefined);
    } catch (error) {
      return err(normalizeDriverError(this.executor.dialect, error, "transaction"));
    }
  }

  public async migrate(
    migrations: readonly SqlMigrationDefinition[],
    signal?: AbortSignal
  ): Promise<Result<AppliedMigrationReport, PersistenceAdapterError>> {
    const baseRes = await this.ensureBaseSchema(signal);
    if (!baseRes.ok) {
      return baseRes;
    }

    const sorted = [...migrations].sort((a, b) => a.version - b.version);
    const appliedVersions: number[] = [];
    const skippedVersions: number[] = [];

    try {
      const existingRows = await this.executor.query<{
        version: number | string;
        name: string;
      }>(
        `SELECT version, name FROM lexsank_schema_migrations ORDER BY version ASC`,
        [],
        signal
      );

      const appliedMap = new Map<number, string>();
      for (const row of existingRows) {
        appliedMap.set(Number(row.version), String(row.name));
      }

      for (const migration of sorted) {
        if (signal?.aborted) {
          return err(
            new PersistenceAdapterError("SQL_OPERATION_ABORTED", "Migration run aborted via signal.")
          );
        }

        const stmts = migration.statementsByDialect[this.executor.dialect] ?? [];
        const stmtDigest = await digestHex("SHA-256", canonicalJson({ name: migration.name, stmts }));
        const recordedSignature = `${migration.name}::${stmtDigest.slice(0, 16)}`;

        const existingName = appliedMap.get(migration.version);
        if (existingName !== undefined) {
          const expectedChecksum = await digestHex("SHA-256", canonicalJson(existingName));
          const currentChecksum = await digestHex("SHA-256", canonicalJson(recordedSignature));
          if (!timingSafeEqualHex(expectedChecksum, currentChecksum)) {
            return err(
              new PersistenceAdapterError(
                "MIGRATION_DRIFT_DETECTED",
                `Migration v${migration.version} drift detected (name or SQL statements altered).`,
                { version: migration.version }
              )
            );
          }
          skippedVersions.push(migration.version);
          continue;
        }

        const nowMs = this.clock.nowMs();

        await this.executor.inTransaction(async (tx) => {
          for (const stmt of stmts) {
            const trimmed = stmt.trim();
            if (trimmed.length > 0) {
              await tx.execute(trimmed, [], signal);
            }
          }

          const insertSql = bindPlaceholders(
            tx.dialect,
            `INSERT INTO lexsank_schema_migrations (version, name, applied_at_ms) VALUES (?, ?, ?)`
          );
          await tx.execute(insertSql, [migration.version, recordedSignature, nowMs], signal);
        }, signal);

        appliedVersions.push(migration.version);
      }

      return ok({ appliedVersions, skippedVersions });
    } catch (error) {
      return err(normalizeDriverError(this.executor.dialect, error, "transaction"));
    }
  }
}
