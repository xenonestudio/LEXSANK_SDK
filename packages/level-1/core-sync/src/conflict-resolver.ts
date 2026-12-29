// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { HlcStamp, SyncConflict, SyncMutation } from "./contracts.js";
import { SyncError } from "./errors.js";
import { compareVersionVectors } from "./version-vector.js";

export type ConflictStrategy = "LWW_HLC" | "EXPLICIT_REJECT" | "MERGE_REDUCER";

export type MergeReducerFn<TPayload = unknown> = (
  conflict: SyncConflict<TPayload>
) => Result<SyncMutation<TPayload>, SyncError>;

export function compareHlcStrict(a: HlcStamp, b: HlcStamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs < b.physicalMs ? -1 : 1;
  if (a.logical !== b.logical) return a.logical < b.logical ? -1 : 1;
  if (a.nodeId === b.nodeId) return 0;
  return a.nodeId < b.nodeId ? -1 : 1;
}

export function resolveSyncConflict<TPayload = unknown>(
  local: SyncMutation<TPayload>,
  remote: SyncMutation<TPayload>,
  strategy: ConflictStrategy,
  mergeReducer?: MergeReducerFn<TPayload>
): Result<SyncMutation<TPayload>, SyncError> {
  const relation = compareVersionVectors(local.versionVector, remote.versionVector);
  if (relation === "after" || relation === "equal") return ok(local);
  if (relation === "before") return ok(remote);

  // Concurrent conflict: apply configured deterministic strategy
  if (strategy === "EXPLICIT_REJECT") {
    return err(
      new SyncError(
        "SYNC_CONFLICT_VERSION",
        `Concurrent conflict detected for entity ${local.entityKey}`,
        409
      )
    );
  }

  if (strategy === "MERGE_REDUCER") {
    if (!mergeReducer) {
      return err(
        new SyncError(
          "SYNC_CONFLICT_VERSION",
          "MERGE_REDUCER strategy requires a mergeReducer function",
          400
        )
      );
    }
    return mergeReducer({ entityKey: local.entityKey, local, remote });
  }

  // LWW_HLC: strict deterministic tie-break on (physicalMs, logical, nodeId)
  const cmp = compareHlcStrict(local.hlc, remote.hlc);
  if (cmp >= 0) return ok(local);
  return ok(remote);
}
