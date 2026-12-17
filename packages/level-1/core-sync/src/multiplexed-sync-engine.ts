// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  err,
  ok,
  type ExecutionContext,
  type KernelError,
  type Result
} from "@lexsank/core-kernel";
import type { HlcStamp } from "@lexsank/core-time";
import {
  compareHlcStamps,
  SyncConvergenceError,
  type IncrementalOperation,
  type SyncDeltaBatch
} from "./incremental-ops.js";
import type { LwwElementSet, LwwElementSnapshot } from "./lww-element-set.js";

export interface MultiplexedFrame {
  readonly channel: "sync.delta" | "sync.anti_entropy" | "sync.ack";
  readonly streamId: string;
  readonly payloadJson: string;
  readonly w3cBinaryTrace?: Uint8Array;
}

export interface SyncTransportPort {
  sendFrame(
    peerId: string,
    frame: MultiplexedFrame,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
}

export interface FlushDeltasReport {
  readonly sentOperations: number;
  readonly batchId?: string;
}

export interface ReceiveBatchReport {
  readonly appliedCount: number;
  readonly duplicateCount: number;
  readonly supersededCount: number;
}

export class MultiplexedSyncCoordinator<T> {
  public constructor(
    private readonly replicaId: string,
    private readonly set: LwwElementSet<T>,
    private readonly transport: SyncTransportPort
  ) {}

  public async flushDeltasToPeer(
    peerId: string,
    tenantId: string,
    namespace: string,
    context: ExecutionContext,
    w3cBinaryTrace?: Uint8Array,
    maxBatchSize = 128
  ): Promise<Result<FlushDeltasReport, KernelError>> {
    const ops = this.set.drainOutbox(maxBatchSize);
    if (ops.length === 0) {
      return ok({ sentOperations: 0 });
    }

    const frontier: Record<string, HlcStamp> = {};
    for (const op of ops) {
      const existing = frontier[op.replicaId];
      if (!existing || compareHlcStamps(op.hlc, existing) > 0) {
        frontier[op.replicaId] = op.hlc;
      }
    }

    let batchDigestHex: string;
    try {
      batchDigestHex = await digestHex(
        "SHA-256",
        canonicalJson({
          tenantId,
          namespace,
          sourceReplicaId: this.replicaId,
          opIds: ops.map((o) => o.opId)
        })
      );
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "SYNC_BATCH_DIGEST_FAILED",
          `Failed to seal incremental delta batch: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }

    const batch: SyncDeltaBatch = {
      batchId: `batch:${this.replicaId}:${batchDigestHex.slice(0, 16)}`,
      tenantId,
      namespace,
      sourceReplicaId: this.replicaId,
      vectorClock: frontier,
      operations: ops,
      batchDigestHex
    };

    const sendRes = await this.transport.sendFrame(
      peerId,
      {
        channel: "sync.delta",
        streamId: `${tenantId}:${namespace}`,
        payloadJson: canonicalJson(batch),
        ...(w3cBinaryTrace ? { w3cBinaryTrace } : {})
      },
      context
    );
    if (!sendRes.ok) return sendRes;

    return ok({ sentOperations: ops.length, batchId: batch.batchId });
  }

  public receiveDeltaBatch(
    batch: SyncDeltaBatch
  ): Result<ReceiveBatchReport, SyncConvergenceError> {
    let appliedCount = 0;
    let duplicateCount = 0;
    let supersededCount = 0;

    for (const op of batch.operations as readonly IncrementalOperation<T>[]) {
      const res = this.set.applyOperation(op);
      if (!res.ok) return res;
      if (res.value.applied) appliedCount += 1;
      if (res.value.duplicate) duplicateCount += 1;
      if (res.value.superseded) supersededCount += 1;
    }

    return ok({ appliedCount, duplicateCount, supersededCount });
  }

  public reconcileFullSnapshot(snapshot: LwwElementSnapshot<T>): {
    readonly addsUpdated: number;
    readonly removesUpdated: number;
  } {
    return this.set.mergeSnapshot(snapshot);
  }
}
