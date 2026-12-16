// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { HmacKeyDescriptor, WebCryptoHmacService } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs, type BackoffOptions } from "@lexsank/core-resilience";
import type { ClockProvider } from "@lexsank/core-time";
import { bindPlaceholders, PersistenceAdapterError, type SqlExecutor } from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";
import { SqlOutboxRepository, type PersistedOutboxRecord } from "./outbox-repo.js";

export interface OutboxTransport {
  publish(
    record: PersistedOutboxRecord,
    signatureHex: string | undefined,
    context: ExecutionContext
  ): Promise<Result<void, PersistenceAdapterError>>;
}

export interface OutboxWorkerOptions {
  readonly batchSize?: number;
  readonly maxAttempts?: number;
  readonly pollIntervalMs?: number;
  readonly staleLockTimeoutMs?: number;
  readonly signingKey?: HmacKeyDescriptor;
  readonly backoff?: BackoffOptions;
}

export interface OutboxBatchStats {
  readonly claimed: number;
  readonly delivered: number;
  readonly retried: number;
  readonly deadLettered: number;
}

export class OutboxWorker {
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly pollIntervalMs: number;
  private readonly staleLockTimeoutMs: number;
  private readonly signingKey: HmacKeyDescriptor | undefined;
  private readonly backoff: BackoffOptions;

  public constructor(
    private readonly executor: SqlExecutor,
    private readonly transport: OutboxTransport,
    private readonly clock: ClockProvider,
    private readonly signer?: WebCryptoHmacService,
    options?: OutboxWorkerOptions
  ) {
    this.batchSize = Math.max(1, Math.min(200, options?.batchSize ?? 50));
    this.maxAttempts = Math.max(1, options?.maxAttempts ?? 5);
    this.pollIntervalMs = Math.max(25, options?.pollIntervalMs ?? 500);
    this.staleLockTimeoutMs = Math.max(5_000, options?.staleLockTimeoutMs ?? 60_000);
    this.signingKey = options?.signingKey;
    this.backoff = options?.backoff ?? { baseMs: 250, maxMs: 30_000, jitterFactor: 0.2 };
  }

  public async recoverStaleProcessing(
    signal?: AbortSignal
  ): Promise<Result<number, PersistenceAdapterError>> {
    try {
      const now = this.clock.nowMs();
      const staleBefore = now - this.staleLockTimeoutMs;
      const sql = bindPlaceholders(
        this.executor.dialect,
        `UPDATE lexsank_outbox
         SET status = 'retrying', next_attempt_at_ms = ?, updated_at_ms = ?, last_error = 'Recovered stale processing lock'
         WHERE status = 'processing' AND updated_at_ms <= ?`
      );
      const res = await this.executor.execute(sql, [now, now, staleBefore], signal);
      return ok(res.affectedRows);
    } catch (error) {
      return err(normalizeDriverError(this.executor.dialect, error, "execute"));
    }
  }

  public async processOnce(
    workerContext: ExecutionContext
  ): Promise<Result<OutboxBatchStats, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(workerContext);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    let claimRes: Result<readonly PersistedOutboxRecord[], PersistenceAdapterError>;
    try {
      claimRes = await this.executor.inTransaction(async (tx) => {
        const txOutbox = new SqlOutboxRepository(tx, this.clock);
        return txOutbox.claimDueBatch(this.batchSize, workerContext);
      }, workerContext.signal);
    } catch (error) {
      return err(normalizeDriverError(this.executor.dialect, error, "transaction"));
    }

    if (!claimRes.ok) {
      return claimRes;
    }

    const outbox = new SqlOutboxRepository(this.executor, this.clock);
    let delivered = 0;
    let retried = 0;
    let deadLettered = 0;

    for (const record of claimRes.value) {
      if (workerContext.signal?.aborted) {
        break;
      }

      const recordCtx: ExecutionContext = {
        tenantId: record.tenantId,
        correlationId: record.correlationId,
        ...(workerContext.signal ? { signal: workerContext.signal } : {})
      };

      let signatureHex: string | undefined;
      if (this.signer && this.signingKey) {
        const signRes = await this.signer.signHex(this.signingKey, record.payloadJson, recordCtx);
        if (!signRes.ok) {
          const nextDelay = computeBackoffMs(record.attempts, this.backoff);
          const statusRes = await outbox.markRetryOrDeadLetter(
            record.id,
            record.attempts,
            this.maxAttempts,
            this.clock.nowMs() + nextDelay,
            `HMAC_SIGN_ERROR: ${signRes.error.message}`,
            workerContext.signal
          );
          if (statusRes.ok && statusRes.value === "dead_letter") {
            deadLettered += 1;
          } else {
            retried += 1;
          }
          continue;
        }
        signatureHex = signRes.value;
      }

      const publishRes = await this.transport.publish(record, signatureHex, recordCtx);
      if (publishRes.ok) {
        const ackRes = await outbox.markDelivered(record.id, workerContext.signal);
        if (ackRes.ok) {
          delivered += 1;
        }
      } else {
        const nextDelay = computeBackoffMs(record.attempts, this.backoff);
        const statusRes = await outbox.markRetryOrDeadLetter(
          record.id,
          record.attempts,
          this.maxAttempts,
          this.clock.nowMs() + nextDelay,
          publishRes.error.message,
          workerContext.signal
        );
        if (statusRes.ok && statusRes.value === "dead_letter") {
          deadLettered += 1;
        } else {
          retried += 1;
        }
      }
    }

    return ok({
      claimed: claimRes.value.length,
      delivered,
      retried,
      deadLettered
    });
  }

  public async runLoop(workerContext: ExecutionContext): Promise<void> {
    while (!workerContext.signal?.aborted) {
      const batchRes = await this.processOnce(workerContext);
      const hasMoreWork = batchRes.ok && batchRes.value.claimed >= this.batchSize;
      const waitMs = hasMoreWork ? 10 : this.pollIntervalMs;

      const sleepRes = await abortableSleep(waitMs, workerContext.signal);
      if (!sleepRes.ok) {
        break;
      }
    }
  }
}
