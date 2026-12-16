// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { PersistenceAdapterError, SqlDialect, SqlExecutor } from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";

export interface PersistenceHealthReport {
  readonly healthy: boolean;
  readonly dialect: SqlDialect;
  readonly pingLatencyMs: number;
  readonly outboxCounts: {
    readonly pending: number;
    readonly processing: number;
    readonly retrying: number;
    readonly deadLetter: number;
  };
}

export async function checkPersistenceHealth(
  executor: SqlExecutor,
  clock: ClockProvider,
  signal?: AbortSignal
): Promise<Result<PersistenceHealthReport, PersistenceAdapterError>> {
  const startMs = clock.nowMs();

  try {
    await executor.query(`SELECT 1 AS ok`, [], signal);
    const pingLatencyMs = Math.max(0, clock.nowMs() - startMs);

    const rows = await executor.query<{ status: string; total: number | string }>(
      `SELECT status, COUNT(*) AS total
       FROM lexsank_outbox
       WHERE status IN ('pending', 'processing', 'retrying', 'dead_letter')
       GROUP BY status`,
      [],
      signal
    );

    const counts = {
      pending: 0,
      processing: 0,
      retrying: 0,
      deadLetter: 0
    };

    for (const row of rows) {
      const n = Number(row.total ?? 0);
      if (row.status === "pending") counts.pending = n;
      else if (row.status === "processing") counts.processing = n;
      else if (row.status === "retrying") counts.retrying = n;
      else if (row.status === "dead_letter") counts.deadLetter = n;
    }

    return ok({
      healthy: true,
      dialect: executor.dialect,
      pingLatencyMs,
      outboxCounts: counts
    });
  } catch (error) {
    return err(normalizeDriverError(executor.dialect, error, "query"));
  }
}
