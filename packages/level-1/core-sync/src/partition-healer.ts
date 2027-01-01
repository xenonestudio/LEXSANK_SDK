// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, compareLex } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  compareHlcStamps,
  SyncConvergenceError,
  type HlcStamp,
  type IncrementalOperation
} from "./incremental-ops.js";
import type {
  CausalRelation,
  CausalVectorClock,
  DivergenceDeltaRange,
  VectorClockState
} from "./vector-clock.js";

export type FieldMergeModality = "LWW_ELEMENT_SET" | "FIELD_LEVEL_MAP" | "CAUSAL_SEQUENCE";

export interface PartitionSummaryEnvelope {
  readonly tenantId: string;
  readonly namespace: string;
  readonly replicaId: string;
  readonly vectorClock: VectorClockState;
  readonly stateDigestHex: string;
  readonly tombstoneHorizonHlc: HlcStamp;
}

export interface PartitionHealingPlan {
  readonly relation: CausalRelation;
  readonly alreadyConverged: boolean;
  readonly requiresFullSnapshotFallback: boolean;
  readonly pullRangesFromRemote: readonly DivergenceDeltaRange[];
  readonly pushRangesToRemote: readonly DivergenceDeltaRange[];
}

export interface ConvergenceReceipt {
  readonly receiptId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly localReplicaId: string;
  readonly remoteReplicaId: string;
  readonly convergedStateDigestHex: string;
  readonly mergedVectorClock: VectorClockState;
  readonly certifiedAtHlc: HlcStamp;
}

export class PartitionHealingCoordinator {
  public constructor(
    private readonly localReplicaId: string,
    private readonly localClock: CausalVectorClock
  ) {}

  public evaluatePartitionDiff(
    localSummary: PartitionSummaryEnvelope,
    remoteSummary: PartitionSummaryEnvelope,
    localOldestRetainedHlc: HlcStamp
  ): Result<PartitionHealingPlan, SyncConvergenceError> {
    if (
      localSummary.tenantId !== remoteSummary.tenantId ||
      localSummary.namespace !== remoteSummary.namespace
    ) {
      return err(
        new SyncConvergenceError(
          "PARTITION_NAMESPACE_MISMATCH",
          "Cannot reconcile partitions from different tenant or namespace."
        )
      );
    }

    if (timingSafeEqualHex(localSummary.stateDigestHex, remoteSummary.stateDigestHex)) {
      return ok({
        relation: "EQUAL",
        alreadyConverged: true,
        requiresFullSnapshotFallback: false,
        pullRangesFromRemote: [],
        pushRangesToRemote: []
      });
    }

    const requiresSnapshotForRemote =
      compareHlcStamps(remoteSummary.tombstoneHorizonHlc, localOldestRetainedHlc) < 0;

    const relation = this.localClock.compare(remoteSummary.vectorClock);
    const localState = this.localClock.snapshot();
    const pullRanges: DivergenceDeltaRange[] = [];
    const pushRanges: DivergenceDeltaRange[] = [];

    const allReplicas = new Set<string>([
      ...Object.keys(localState),
      ...Object.keys(remoteSummary.vectorClock)
    ]);

    for (const replicaId of allReplicas) {
      const localSeq = localState[replicaId]?.seq ?? 0;
      const remoteSeq = remoteSummary.vectorClock[replicaId]?.seq ?? 0;

      if (remoteSeq > localSeq) {
        pullRanges.push({ replicaId, localSeq, remoteSeq, missingFromSeq: localSeq + 1 });
      } else if (localSeq > remoteSeq) {
        pushRanges.push({ replicaId, localSeq, remoteSeq, missingFromSeq: remoteSeq + 1 });
      }
    }

    return ok({
      relation,
      alreadyConverged: false,
      requiresFullSnapshotFallback: requiresSnapshotForRemote,
      pullRangesFromRemote: pullRanges,
      pushRangesToRemote: pushRanges
    });
  }

  public sortConcurrentOperationsDeterministically(
    ops: readonly IncrementalOperation[]
  ): readonly IncrementalOperation[] {
    return [...ops].sort((a, b) => {
      const hlcCmp = compareHlcStamps(a.hlc, b.hlc);
      if (hlcCmp !== 0) return hlcCmp;
      const repCmp = compareLex(a.replicaId, b.replicaId);
      if (repCmp !== 0) return repCmp;
      return compareLex(a.opId, b.opId);
    });
  }

  public async certifyConvergence(
    tenantId: string,
    namespace: string,
    remoteReplicaId: string,
    localStateDigestHex: string,
    remoteStateDigestHex: string,
    certifiedAtHlc: HlcStamp,
    context: ExecutionContext
  ): Promise<Result<ConvergenceReceipt, SyncConvergenceError>> {
    if (context.signal?.aborted) {
      return err(new SyncConvergenceError("HEALING_ABORTED", "Convergence certification aborted."));
    }

    if (!timingSafeEqualHex(localStateDigestHex, remoteStateDigestHex)) {
      return err(
        new SyncConvergenceError(
          "STATE_DIGEST_DIVERGENCE",
          "State digests do not match after applying partition deltas.",
          { localStateDigestHex, remoteStateDigestHex }
        )
      );
    }

    const mergedVectorClock = this.localClock.snapshot();
    let receiptDigest: string;
    try {
      receiptDigest = await digestHex(
        "SHA-256",
        canonicalJson({
          tenantId,
          namespace,
          localReplicaId: this.localReplicaId,
          remoteReplicaId,
          convergedStateDigestHex: localStateDigestHex,
          mergedVectorClock,
          certifiedAtHlc
        })
      );
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "RECEIPT_DIGEST_FAILED",
          `Failed signing convergence receipt: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }

    return ok({
      receiptId: receiptDigest.slice(0, 32),
      tenantId,
      namespace,
      localReplicaId: this.localReplicaId,
      remoteReplicaId,
      convergedStateDigestHex: localStateDigestHex,
      mergedVectorClock,
      certifiedAtHlc
    });
  }
}
