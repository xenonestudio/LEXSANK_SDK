// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs } from "@lexsank/core-resilience";
import { BoundedHlcClock, SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { SyncAck, SyncDeltaBatch } from "./contracts.js";
import { SyncError } from "./errors.js";
import type { StateLogPort, SyncTransportPort } from "./ports.js";
import { FencingTokenGuard, MutationDeduplicator, verifyMutationPayloadHash } from "./race-guard.js";

export interface SyncEngineOptions {
  readonly nodeId: string;
  readonly stateLog: StateLogPort;
  readonly transport: SyncTransportPort;
  readonly clock?: ClockProvider;
  readonly maxDriftMs?: number;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly dedupMaxEntries?: number;
  readonly dedupTtlMs?: number;
}

export interface SyncCycleSummary {
  readonly pushedCount: number;
  readonly pulledCount: number;
  readonly appliedCount: number;
  readonly duplicateCount: number;
  readonly nextCursor?: string;
}

export class SyncEngine {
  private readonly stateLog: StateLogPort;
  private readonly transport: SyncTransportPort;
  private readonly hlcClock: BoundedHlcClock;
  private readonly fencingGuard = new FencingTokenGuard();
  private readonly deduplicator: MutationDeduplicator;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;

  public constructor(options: SyncEngineOptions) {
    const clock = options.clock ?? new SystemClock();
    this.stateLog = options.stateLog;
    this.transport = options.transport;
    this.hlcClock = new BoundedHlcClock(
      options.nodeId,
      clock,
      options.maxDriftMs !== undefined ? { maxDriftMs: options.maxDriftMs } : undefined
    );
    this.deduplicator = new MutationDeduplicator({
      maxEntries: options.dedupMaxEntries ?? 4096,
      ttlMs: options.dedupTtlMs ?? 300_000,
      clock
    });
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.baseBackoffMs = Math.max(1, options.baseBackoffMs ?? 10);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 200);
  }

  private async withRetry<T>(
    ctx: ExecutionContext,
    fn: () => Promise<Result<T, SyncError>>
  ): Promise<Result<T, SyncError>> {
    let lastError = new SyncError("SYNC_PORT_FAILURE", "Sync port failed", 503);
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      if (ctx.signal?.aborted) {
        return err(new SyncError("SYNC_ABORTED", "Sync operation aborted", 499));
      }
      const res = await fn();
      if (res.ok) return res;
      lastError = res.error;
      if (attempt + 1 >= this.maxRetries || lastError.syncCode !== "SYNC_PORT_FAILURE") {
        return res;
      }
      const delay = computeBackoffMs(attempt, {
        baseMs: this.baseBackoffMs,
        maxMs: this.maxBackoffMs,
        jitterFactor: 0.1
      });
      const sleep = await abortableSleep(delay, ctx.signal);
      if (!sleep.ok) {
        return err(new SyncError("SYNC_ABORTED", "Sync retry backoff aborted", 499));
      }
    }
    return err(lastError);
  }

  public async pushPending(
    streamId: string,
    afterCursor: string | undefined,
    limit: number,
    ctx: ExecutionContext
  ): Promise<Result<SyncAck, SyncError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new SyncError("SYNC_ABORTED", active.error.message, active.error.statusCode));
    }

    const batchRes = await this.withRetry(ctx, () =>
      this.stateLog.readSince(streamId, afterCursor, limit, ctx)
    );
    if (!batchRes.ok) return batchRes;

    if (batchRes.value.mutations.length === 0) {
      return ok({
        streamId,
        acceptedMutationIds: [],
        rejectedMutationIds: [],
        latestRevision: 0
      });
    }

    return this.withRetry(ctx, () => this.transport.pushDeltas(batchRes.value, ctx));
  }

  public async pullAndApply(
    streamId: string,
    sinceCursor: string | undefined,
    limit: number,
    ctx: ExecutionContext
  ): Promise<Result<SyncCycleSummary, SyncError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new SyncError("SYNC_ABORTED", active.error.message, active.error.statusCode));
    }

    const pulledRes = await this.withRetry(ctx, () =>
      this.transport.pullDeltas(streamId, sinceCursor, limit, ctx)
    );
    if (!pulledRes.ok) return pulledRes;

    const batch: SyncDeltaBatch = pulledRes.value;
    let appliedCount = 0;
    let duplicateCount = 0;

    for (const mut of batch.mutations) {
      if (ctx.signal?.aborted) {
        return err(new SyncError("SYNC_ABORTED", "Sync pull aborted during apply", 499));
      }

      const hlcCheck = this.hlcClock.receive(mut.hlc);
      if (!hlcCheck.ok) {
        return err(
          new SyncError(
            "SYNC_CLOCK_DRIFT_EXCEEDED",
            `Mutation ${mut.mutationId} exceeds HLC drift limit`,
            409
          )
        );
      }

      const fenceRes = this.fencingGuard.checkAndAdvance(mut.streamId, mut.fencingToken);
      if (!fenceRes.ok) return fenceRes;

      const hashRes = await verifyMutationPayloadHash(mut);
      if (!hashRes.ok) return hashRes;

      const dedupRes = this.deduplicator.checkAndRecord(mut.tenantId, mut.idempotencyKey, mut.mutationId);
      if (!dedupRes.ok) {
        duplicateCount += 1;
        continue;
      }

      const appendRes = await this.stateLog.appendIfExpected(mut, ctx);
      if (!appendRes.ok) return appendRes;
      appliedCount += 1;
    }

    return ok({
      pushedCount: 0,
      pulledCount: batch.mutations.length,
      appliedCount,
      duplicateCount,
      ...(batch.nextCursor !== undefined ? { nextCursor: batch.nextCursor } : {})
    });
  }
}
