// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type KernelError, type Result } from "@lexsank/core-kernel";
import { SyncConvergenceError, type HlcStamp, type IncrementalOperation } from "./incremental-ops.js";
import type { VectorClockState } from "./vector-clock.js";

export type WalRecordKind = "OP_BATCH" | "TOMBSTONE_BARRIER" | "CHECKPOINT_MARKER";

export interface WalSegmentEntry {
  readonly segmentId: string;
  readonly sequenceNumber: number;
  readonly tenantId: string;
  readonly namespace: string;
  readonly kind: WalRecordKind;
  readonly createdAtHlc: HlcStamp;
  readonly operations: readonly IncrementalOperation[];
  readonly vectorClock: VectorClockState;
  readonly checksumHex: string;
}

export interface PersistedSnapshot {
  readonly snapshotId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly schemaVersion: number;
  readonly createdAtHlc: HlcStamp;
  readonly lastIncludedWalSeq: number;
  readonly vectorClock: VectorClockState;
  readonly statePayloadCanonical: string;
  readonly stateDigestHex: string;
  readonly activeEntryCount: number;
  readonly tombstoneCount: number;
}

export interface SyncStorageEnginePort {
  appendWalEntries(entries: readonly WalSegmentEntry[]): Promise<Result<void, KernelError>>;
  readWalEntriesAfter(
    tenantId: string,
    namespace: string,
    afterSequenceNumber: number,
    limit: number
  ): Promise<Result<readonly WalSegmentEntry[], KernelError>>;
  truncateWalUpTo(
    tenantId: string,
    namespace: string,
    inclusiveSequenceNumber: number
  ): Promise<Result<number, KernelError>>;
  writeSnapshot(snapshot: PersistedSnapshot): Promise<Result<void, KernelError>>;
  readLatestValidSnapshot(
    tenantId: string,
    namespace: string
  ): Promise<Result<PersistedSnapshot | null, KernelError>>;
  pruneSnapshotsExceptLatest(
    tenantId: string,
    namespace: string,
    keepCount: number
  ): Promise<Result<number, KernelError>>;
}

export interface NonBlockingWalConfig {
  readonly flushIntervalMs: number;
  readonly maxBatchOps: number;
  readonly maxPendingQueueSize: number;
  readonly scheduleFlush: (callback: () => void, delayMs: number) => unknown;
  readonly cancelFlush: (timerHandle: unknown) => void;
  readonly nowHlc: () => HlcStamp;
}

export class NonBlockingWalWriter {
  private readonly pendingOps: IncrementalOperation[] = [];
  private readonly waiters: Array<(res: Result<WalSegmentEntry, SyncConvergenceError>) => void> = [];
  private flushTimer: unknown = null;
  private isFlushing = false;
  private nextSequence: number;

  public constructor(
    private readonly tenantId: string,
    private readonly namespace: string,
    private readonly segmentPrefix: string,
    initialSequence: number,
    private readonly storage: SyncStorageEnginePort,
    private readonly getVectorClock: () => VectorClockState,
    private readonly config: NonBlockingWalConfig
  ) {
    this.nextSequence = initialSequence;
  }

  public get currentSequence(): number {
    return this.nextSequence;
  }

  public get queueDepth(): number {
    return this.pendingOps.length;
  }

  public enqueue(op: IncrementalOperation): Promise<Result<WalSegmentEntry, SyncConvergenceError>> {
    if (this.pendingOps.length >= this.config.maxPendingQueueSize) {
      return Promise.resolve(
        err(
          new SyncConvergenceError(
            "SYNC_WAL_BACKPRESSURE_OVERFLOW",
            "WAL write queue reached maximum backpressure threshold.",
            { queueDepth: this.pendingOps.length, max: this.config.maxPendingQueueSize }
          )
        )
      );
    }

    this.pendingOps.push(op);

    return new Promise((resolve) => {
      this.waiters.push(resolve);

      if (this.pendingOps.length >= this.config.maxBatchOps) {
        this.clearScheduledFlush();
        void this.flushNow();
      } else if (this.flushTimer === null && !this.isFlushing) {
        this.flushTimer = this.config.scheduleFlush(() => {
          this.flushTimer = null;
          void this.flushNow();
        }, this.config.flushIntervalMs);
      }
    });
  }

  public async flushNow(): Promise<void> {
    if (this.isFlushing || this.pendingOps.length === 0) return;

    this.isFlushing = true;
    this.clearScheduledFlush();

    const batchOps = this.pendingOps.splice(0, this.config.maxBatchOps);
    const batchWaiters = this.waiters.splice(0, batchOps.length);

    try {
      const seq = ++this.nextSequence;
      const createdAtHlc = this.config.nowHlc();
      const vectorClock = this.getVectorClock();
      const segmentId = `${this.segmentPrefix}-${String(seq).padStart(10, "0")}`;

      const canonicalEnvelope = canonicalJson({
        segmentId,
        sequenceNumber: seq,
        tenantId: this.tenantId,
        namespace: this.namespace,
        kind: "OP_BATCH",
        createdAtHlc,
        operations: batchOps,
        vectorClock
      });

      let checksumHex: string;
      try {
        checksumHex = await digestHex("SHA-256", canonicalEnvelope);
      } catch (cause) {
        this.nextSequence -= 1;
        const failure = new SyncConvergenceError(
          "SYNC_WAL_CHECKSUM_FAILED",
          `Failed computing SHA-256 checksum for WAL segment: ${cause instanceof Error ? cause.message : String(cause)}`
        );
        for (const resolve of batchWaiters) resolve(err(failure));
        return;
      }

      const entry: WalSegmentEntry = {
        segmentId,
        sequenceNumber: seq,
        tenantId: this.tenantId,
        namespace: this.namespace,
        kind: "OP_BATCH",
        createdAtHlc,
        operations: batchOps,
        vectorClock,
        checksumHex
      };

      const writeRes = await this.storage.appendWalEntries([entry]);
      if (!writeRes.ok) {
        this.nextSequence -= 1;
        const failure = new SyncConvergenceError(
          "SYNC_WAL_APPEND_FAILED",
          `Failed persisting WAL batch in local engine: ${writeRes.error.message}`,
          { segmentId, sequenceNumber: seq }
        );
        for (const resolve of batchWaiters) resolve(err(failure));
        return;
      }

      for (const resolve of batchWaiters) resolve(ok(entry));
    } finally {
      this.isFlushing = false;
      if (this.pendingOps.length > 0 && this.flushTimer === null) {
        this.flushTimer = this.config.scheduleFlush(() => {
          this.flushTimer = null;
          void this.flushNow();
        }, 0);
      }
    }
  }

  private clearScheduledFlush(): void {
    if (this.flushTimer !== null) {
      this.config.cancelFlush(this.flushTimer);
      this.flushTimer = null;
    }
  }
}
