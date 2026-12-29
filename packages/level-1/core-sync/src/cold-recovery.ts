// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import {
  compareHlcStamps,
  SyncConvergenceError,
  type HlcStamp,
  type IncrementalOperation
} from "./incremental-ops.js";
import type { PersistedSnapshot, SyncStorageEnginePort, WalSegmentEntry } from "./local-persistence.js";
import type { SerializableCrdtEntry } from "./snapshot-manager.js";
import type { VectorClockState } from "./vector-clock.js";

export interface ColdBootRecoveryReport<T = unknown> {
  readonly tenantId: string;
  readonly namespace: string;
  readonly restoredFromSnapshotId: string | null;
  readonly baseWalSequence: number;
  readonly finalWalSequence: number;
  readonly replayedSegmentsCount: number;
  readonly replayedOperationsCount: number;
  readonly droppedCorruptTailSegments: number;
  readonly requiresFullRemoteResync: boolean;
  readonly highestObservedHlc: HlcStamp | null;
  readonly vectorClock: VectorClockState;
  readonly entries: readonly SerializableCrdtEntry<T>[];
}

export class ColdBootRecoveryOrchestrator {
  public constructor(
    private readonly storage: SyncStorageEnginePort,
    private readonly walPageSize = 200
  ) {}

  public async recover<T>(
    tenantId: string,
    namespace: string,
    applyOperation: (
      stateMap: Map<string, SerializableCrdtEntry<T>>,
      op: IncrementalOperation<T>
    ) => void
  ): Promise<Result<ColdBootRecoveryReport<T>, SyncConvergenceError>> {
    const stateMap = new Map<string, SerializableCrdtEntry<T>>();
    let restoredFromSnapshotId: string | null = null;
    let baseWalSequence = 0;
    let highestObservedHlc: HlcStamp | null = null;
    let vectorClock: VectorClockState = {};
    let requiresFullRemoteResync = false;

    const snapRes = await this.storage.readLatestValidSnapshot(tenantId, namespace);
    if (!snapRes.ok) {
      return err(
        new SyncConvergenceError(
          "SYNC_RECOVERY_SNAPSHOT_READ_FAILED",
          `Failed reading latest local snapshot: ${snapRes.error.message}`
        )
      );
    }

    const snapshot: PersistedSnapshot | null = snapRes.value;
    if (snapshot !== null) {
      let digestMatches = false;
      try {
        const computed = await digestHex("SHA-256", snapshot.statePayloadCanonical);
        digestMatches = timingSafeEqualHex(computed, snapshot.stateDigestHex);
      } catch {
        digestMatches = false;
      }

      if (digestMatches) {
        try {
          const parsed = JSON.parse(snapshot.statePayloadCanonical, safeJsonReviver) as {
            readonly entries: readonly string[];
          };
          for (const rawEntry of parsed.entries) {
            const entry = JSON.parse(rawEntry, safeJsonReviver) as SerializableCrdtEntry<T>;
            stateMap.set(entry.key, entry);
          }
          restoredFromSnapshotId = snapshot.snapshotId;
          baseWalSequence = snapshot.lastIncludedWalSeq;
          highestObservedHlc = snapshot.createdAtHlc;
          vectorClock = snapshot.vectorClock;
        } catch {
          requiresFullRemoteResync = true;
        }
      } else {
        requiresFullRemoteResync = true;
      }
    }

    let cursorSeq = baseWalSequence;
    let replayedSegmentsCount = 0;
    let replayedOperationsCount = 0;
    let droppedCorruptTailSegments = 0;

    while (true) {
      const pageRes = await this.storage.readWalEntriesAfter(
        tenantId,
        namespace,
        cursorSeq,
        this.walPageSize
      );
      if (!pageRes.ok) {
        return err(
          new SyncConvergenceError(
            "SYNC_RECOVERY_WAL_READ_FAILED",
            `Failed reading WAL segments during cold recovery: ${pageRes.error.message}`,
            { afterSequence: cursorSeq }
          )
        );
      }

      const segments = pageRes.value;
      if (segments.length === 0) break;

      for (let idx = 0; idx < segments.length; idx++) {
        const seg = segments[idx] as WalSegmentEntry;
        const expectedCanonical = canonicalJson({
          segmentId: seg.segmentId,
          sequenceNumber: seg.sequenceNumber,
          tenantId: seg.tenantId,
          namespace: seg.namespace,
          kind: seg.kind,
          createdAtHlc: seg.createdAtHlc,
          operations: seg.operations,
          vectorClock: seg.vectorClock
        });

        let isIntact = false;
        try {
          isIntact = (await digestHex("SHA-256", expectedCanonical)) === seg.checksumHex;
        } catch {
          isIntact = false;
        }

        if (!isIntact) {
          const isLastKnownSegment =
            idx === segments.length - 1 && segments.length < this.walPageSize;
          if (isLastKnownSegment) {
            droppedCorruptTailSegments += 1;
          } else {
            requiresFullRemoteResync = true;
          }
          break;
        }

        for (const op of seg.operations as readonly IncrementalOperation<T>[]) {
          applyOperation(stateMap, op);
          replayedOperationsCount += 1;
        }

        if (
          highestObservedHlc === null ||
          compareHlcStamps(seg.createdAtHlc, highestObservedHlc) > 0
        ) {
          highestObservedHlc = seg.createdAtHlc;
        }

        vectorClock = seg.vectorClock;
        cursorSeq = seg.sequenceNumber;
        replayedSegmentsCount += 1;
      }

      if (
        droppedCorruptTailSegments > 0 ||
        requiresFullRemoteResync ||
        segments.length < this.walPageSize
      ) {
        break;
      }
    }

    return ok({
      tenantId,
      namespace,
      restoredFromSnapshotId,
      baseWalSequence,
      finalWalSequence: cursorSeq,
      replayedSegmentsCount,
      replayedOperationsCount,
      droppedCorruptTailSegments,
      requiresFullRemoteResync,
      highestObservedHlc,
      vectorClock,
      entries: Array.from(stateMap.values())
    });
  }
}
