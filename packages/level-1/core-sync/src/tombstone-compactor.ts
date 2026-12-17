// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { compareHlcStamps, SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";
import type { SerializableCrdtEntry } from "./snapshot-manager.js";
import type { VectorClockState } from "./vector-clock.js";

export interface PeerAckFrontier {
  readonly peerReplicaId: string;
  readonly acknowledgedVectorClock: VectorClockState;
  readonly minObservedHlc: HlcStamp;
  readonly lastSeenPhysicalMs: number;
}

export interface TombstoneGcPolicy {
  readonly minTombstoneRetentionMs: number;
  readonly maxOfflinePeerToleranceMs: number;
  readonly minActivePeersRequired: number;
}

export interface TombstoneCompactionResult<T = unknown> {
  readonly survivingEntries: readonly SerializableCrdtEntry<T>[];
  readonly purgedKeys: readonly string[];
  readonly newGcHorizonHlc: HlcStamp | null;
  readonly retainedTombstoneCount: number;
}

export class CausalTombstoneCompactor {
  public constructor(private readonly policy: TombstoneGcPolicy) {}

  public computeCausalStabilityFrontier(
    localReplicaId: string,
    localMinHlc: HlcStamp,
    peerFrontiers: readonly PeerAckFrontier[],
    currentPhysicalMs: number
  ): Result<HlcStamp | null, SyncConvergenceError> {
    const eligiblePeers = peerFrontiers.filter((p) => p.peerReplicaId !== localReplicaId);
    if (eligiblePeers.length < this.policy.minActivePeersRequired) {
      return ok(null);
    }

    let safeFrontier: HlcStamp = localMinHlc;
    for (const peer of eligiblePeers) {
      if (currentPhysicalMs - peer.lastSeenPhysicalMs > this.policy.maxOfflinePeerToleranceMs) {
        return ok(null);
      }
      if (compareHlcStamps(peer.minObservedHlc, safeFrontier) < 0) {
        safeFrontier = peer.minObservedHlc;
      }
    }

    return ok(safeFrontier);
  }

  public compactEntries<T>(
    entries: readonly SerializableCrdtEntry<T>[],
    stabilityFrontierHlc: HlcStamp | null,
    previousGcHorizonHlc: HlcStamp | null,
    currentPhysicalMs: number
  ): TombstoneCompactionResult<T> {
    if (stabilityFrontierHlc === null) {
      return {
        survivingEntries: entries,
        purgedKeys: [],
        newGcHorizonHlc: previousGcHorizonHlc,
        retainedTombstoneCount: entries.filter((e) => e.isTombstone).length
      };
    }

    const survivingEntries: SerializableCrdtEntry<T>[] = [];
    const purgedKeys: string[] = [];
    let maxPurgedHlc: HlcStamp | null = previousGcHorizonHlc;
    let retainedTombstoneCount = 0;

    for (const entry of entries) {
      if (!entry.isTombstone || !entry.removeHlc) {
        survivingEntries.push(entry);
        continue;
      }

      const ageMs = currentPhysicalMs - entry.removeHlc.physicalMs;
      const isPastGraceWindow = ageMs >= this.policy.minTombstoneRetentionMs;
      const isCausallyStable = compareHlcStamps(entry.removeHlc, stabilityFrontierHlc) <= 0;

      if (isPastGraceWindow && isCausallyStable) {
        purgedKeys.push(entry.key);
        if (maxPurgedHlc === null || compareHlcStamps(entry.removeHlc, maxPurgedHlc) > 0) {
          maxPurgedHlc = entry.removeHlc;
        }
      } else {
        retainedTombstoneCount += 1;
        survivingEntries.push(entry);
      }
    }

    return {
      survivingEntries,
      purgedKeys,
      newGcHorizonHlc: maxPurgedHlc,
      retainedTombstoneCount
    };
  }

  public validateIncomingOperationHorizon(
    opHlc: HlcStamp,
    gcHorizonHlc: HlcStamp | null
  ): Result<void, SyncConvergenceError> {
    if (gcHorizonHlc !== null && compareHlcStamps(opHlc, gcHorizonHlc) <= 0) {
      return err(
        new SyncConvergenceError(
          "SYNC_STALE_REPLICA_REQUIRES_FULL_SNAPSHOT",
          "Incoming operation precedes the compacted tombstone horizon; full snapshot resync is required.",
          { opHlc, gcHorizonHlc }
        )
      );
    }
    return ok(undefined);
  }
}
