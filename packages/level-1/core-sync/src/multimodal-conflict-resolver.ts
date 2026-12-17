// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { compareHlcStamps, SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";

export type PayloadModality =
  | "SCALAR_LWW"
  | "COMPOSITE_RECORD_LWW"
  | "EPHEMERAL_STREAM"
  | "IMMUTABLE_BLOB_REF";

export interface MultimodalFieldEntry<V = unknown> {
  readonly value: V;
  readonly hlc: HlcStamp;
  readonly opId: string;
}

export interface MultimodalArtifactState {
  readonly artifactId: string;
  readonly modality: PayloadModality;
  readonly fields: Readonly<Record<string, MultimodalFieldEntry>>;
  readonly blobDigests?: readonly string[];
}

export interface ConflictResolutionTrace {
  readonly artifactId: string;
  readonly modality: PayloadModality;
  readonly resolvedFields: number;
  readonly localWins: number;
  readonly remoteWins: number;
  readonly mergedBlobs: number;
  readonly stateDigestHex: string;
}

export class MultimodalConflictResolver {
  public async resolveConcurrentStates(
    local: MultimodalArtifactState,
    remote: MultimodalArtifactState
  ): Promise<
    Result<{ readonly merged: MultimodalArtifactState; readonly trace: ConflictResolutionTrace }, SyncConvergenceError>
  > {
    if (local.artifactId !== remote.artifactId || local.modality !== remote.modality) {
      return err(
        new SyncConvergenceError(
          "SYNC_MULTIMODAL_TYPE_MISMATCH",
          "Cannot merge artifacts with different ID or modality.",
          {
            localId: local.artifactId,
            remoteId: remote.artifactId,
            localModality: local.modality,
            remoteModality: remote.modality
          }
        )
      );
    }

    const mergedFields: Record<string, MultimodalFieldEntry> = Object.create(null) as Record<string, MultimodalFieldEntry>;
    const allFieldKeys = new Set<string>([...Object.keys(local.fields), ...Object.keys(remote.fields)]);
    let localWins = 0;
    let remoteWins = 0;

    for (const key of [...allFieldKeys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const localEntry = Object.hasOwn(local.fields, key) ? local.fields[key] : undefined;
      const remoteEntry = Object.hasOwn(remote.fields, key) ? remote.fields[key] : undefined;

      if (localEntry && !remoteEntry) {
        mergedFields[key] = localEntry;
        localWins += 1;
      } else if (!localEntry && remoteEntry) {
        mergedFields[key] = remoteEntry;
        remoteWins += 1;
      } else if (localEntry && remoteEntry) {
        const cmp = compareHlcStamps(remoteEntry.hlc, localEntry.hlc);
        if (cmp > 0 || (cmp === 0 && remoteEntry.opId > localEntry.opId)) {
          mergedFields[key] = remoteEntry;
          remoteWins += 1;
        } else {
          mergedFields[key] = localEntry;
          localWins += 1;
        }
      }
    }

    let mergedBlobs: readonly string[] | undefined;
    if (local.modality === "IMMUTABLE_BLOB_REF" || local.blobDigests || remote.blobDigests) {
      const blobSet = new Set<string>([...(local.blobDigests ?? []), ...(remote.blobDigests ?? [])]);
      mergedBlobs = [...blobSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }

    const merged: MultimodalArtifactState = {
      artifactId: local.artifactId,
      modality: local.modality,
      fields: mergedFields,
      ...(mergedBlobs ? { blobDigests: mergedBlobs } : {})
    };

    let stateDigestHex: string;
    try {
      stateDigestHex = await digestHex("SHA-256", canonicalJson(merged));
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "SYNC_MERGE_DIGEST_FAILED",
          `Failed computing merged state digest: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }

    return ok({
      merged,
      trace: {
        artifactId: local.artifactId,
        modality: local.modality,
        resolvedFields: Object.keys(mergedFields).length,
        localWins,
        remoteWins,
        mergedBlobs: mergedBlobs?.length ?? 0,
        stateDigestHex
      }
    });
  }
}
