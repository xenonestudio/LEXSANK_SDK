// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";
import type { PersistedSnapshot, SyncStorageEnginePort } from "./local-persistence.js";
import type { VectorClockState } from "./vector-clock.js";

export interface SerializableCrdtEntry<T = unknown> {
  readonly key: string;
  readonly value?: T;
  readonly addHlc?: HlcStamp;
  readonly removeHlc?: HlcStamp;
  readonly isTombstone: boolean;
}

export interface SnapshotCaptureView<T = unknown> {
  readonly tenantId: string;
  readonly namespace: string;
  readonly schemaVersion: number;
  readonly capturedAtHlc: HlcStamp;
  readonly lastIncludedWalSeq: number;
  readonly vectorClock: VectorClockState;
  readonly entries: readonly SerializableCrdtEntry<T>[];
}

export interface CooperativeSnapshotOptions {
  readonly walSegmentThreshold: number;
  readonly chunkSize: number;
  readonly retainedSnapshots: number;
  readonly yieldControl: () => Promise<void>;
}

export class CooperativeSnapshotManager {
  private isSnapshotting = false;

  public constructor(
    private readonly storage: SyncStorageEnginePort,
    private readonly options: CooperativeSnapshotOptions
  ) {}

  public shouldTriggerSnapshot(currentWalSeq: number, lastSnapshotWalSeq: number): boolean {
    if (this.isSnapshotting) return false;
    return currentWalSeq - lastSnapshotWalSeq >= this.options.walSegmentThreshold;
  }

  public async createCooperativeSnapshot<T>(
    captureView: () => SnapshotCaptureView<T>
  ): Promise<Result<PersistedSnapshot, SyncConvergenceError>> {
    if (this.isSnapshotting) {
      return err(
        new SyncConvergenceError(
          "SYNC_SNAPSHOT_ALREADY_RUNNING",
          "A cooperative snapshotting pass is already in progress."
        )
      );
    }

    this.isSnapshotting = true;
    try {
      const view = captureView();
      const sortedEntries = [...view.entries].sort((a, b) =>
        a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      );

      const serializedChunks: string[] = [];
      let activeEntryCount = 0;
      let tombstoneCount = 0;
      const chunkSize = Math.max(1, this.options.chunkSize);

      for (let i = 0; i < sortedEntries.length; i += chunkSize) {
        const slice = sortedEntries.slice(i, i + chunkSize);
        for (const entry of slice) {
          if (entry.isTombstone) tombstoneCount += 1;
          else activeEntryCount += 1;
          serializedChunks.push(canonicalJson(entry));
        }
        if (i + chunkSize < sortedEntries.length) {
          await this.options.yieldControl();
        }
      }

      const statePayloadCanonical = canonicalJson({
        schemaVersion: view.schemaVersion,
        entries: serializedChunks
      });

      let stateDigestHex: string;
      try {
        stateDigestHex = await digestHex("SHA-256", statePayloadCanonical);
      } catch (cause) {
        return err(
          new SyncConvergenceError(
            "SYNC_SNAPSHOT_DIGEST_FAILED",
            `Failed computing SHA-256 snapshot digest: ${cause instanceof Error ? cause.message : String(cause)}`
          )
        );
      }

      const snapshotId = `snap-${view.capturedAtHlc.physicalMs}-${view.lastIncludedWalSeq}-${stateDigestHex.slice(0, 12)}`;
      const snapshot: PersistedSnapshot = {
        snapshotId,
        tenantId: view.tenantId,
        namespace: view.namespace,
        schemaVersion: view.schemaVersion,
        createdAtHlc: view.capturedAtHlc,
        lastIncludedWalSeq: view.lastIncludedWalSeq,
        vectorClock: view.vectorClock,
        statePayloadCanonical,
        stateDigestHex,
        activeEntryCount,
        tombstoneCount
      };

      const writeRes = await this.storage.writeSnapshot(snapshot);
      if (!writeRes.ok) {
        return err(
          new SyncConvergenceError(
            "SYNC_SNAPSHOT_PERSIST_FAILED",
            `Failed writing snapshot to local storage: ${writeRes.error.message}`,
            { snapshotId }
          )
        );
      }

      await this.storage.truncateWalUpTo(view.tenantId, view.namespace, view.lastIncludedWalSeq);
      await this.storage.pruneSnapshotsExceptLatest(
        view.tenantId,
        view.namespace,
        Math.max(2, this.options.retainedSnapshots)
      );

      return ok(snapshot);
    } finally {
      this.isSnapshotting = false;
    }
  }
}
