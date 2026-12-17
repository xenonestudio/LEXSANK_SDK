// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { KernelError, ok, err, type Result } from "@lexsank/core-kernel";
import type { HlcStamp } from "@lexsank/core-time";

export type { HlcStamp };

export type SyncOperationKind = "ADD" | "REMOVE" | "MERGE_STATE" | "TOMBSTONE_GC";

export interface IncrementalOperation<T = unknown> {
  readonly opId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly replicaId: string;
  readonly kind: SyncOperationKind;
  readonly elementKey: string;
  readonly payload?: T;
  readonly hlc: HlcStamp;
  readonly causalParents: readonly string[];
  readonly traceParent?: string;
}

export interface SyncDeltaBatch {
  readonly batchId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly sourceReplicaId: string;
  readonly vectorClock: Readonly<Record<string, HlcStamp>>;
  readonly operations: readonly IncrementalOperation[];
  readonly batchDigestHex: string;
}

export class SyncConvergenceError extends KernelError {
  public constructor(
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super({ code, message, statusCode: 409, ...(details ? { details } : {}) });
    this.name = "SyncConvergenceError";
  }
}

export function compareHlcStamps(a: HlcStamp, b: HlcStamp): -1 | 0 | 1 {
  if (a.physicalMs !== b.physicalMs) {
    return a.physicalMs < b.physicalMs ? -1 : 1;
  }
  if (a.logical !== b.logical) {
    return a.logical < b.logical ? -1 : 1;
  }
  if (a.nodeId !== b.nodeId) {
    return a.nodeId < b.nodeId ? -1 : 1;
  }
  return 0;
}

export async function computeOperationDigest(
  op: Omit<IncrementalOperation, "opId">
): Promise<Result<string, SyncConvergenceError>> {
  try {
    const canonical = canonicalJson({
      tenantId: op.tenantId,
      namespace: op.namespace,
      replicaId: op.replicaId,
      kind: op.kind,
      elementKey: op.elementKey,
      payload: op.payload ?? null,
      hlc: op.hlc,
      causalParents: [...op.causalParents].sort()
    });
    const hash = await digestHex("SHA-256", canonical);
    return ok(hash);
  } catch (cause) {
    return err(
      new SyncConvergenceError(
        "SYNC_OP_DIGEST_FAILED",
        `Failed to compute SHA-256 digest for sync operation: ${cause instanceof Error ? cause.message : String(cause)}`
      )
    );
  }
}
