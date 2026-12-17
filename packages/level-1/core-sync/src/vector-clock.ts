// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { compareHlcStamps, SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";

export type CausalRelation = "EQUAL" | "BEFORE" | "AFTER" | "CONCURRENT";

export interface VectorClockEntry {
  readonly seq: number;
  readonly hlc: HlcStamp;
}

export type VectorClockState = Readonly<Record<string, VectorClockEntry>>;

export interface DivergenceDeltaRange {
  readonly replicaId: string;
  readonly remoteSeq: number;
  readonly localSeq: number;
  readonly missingFromSeq: number;
}

export class CausalVectorClock {
  private readonly entries = new Map<string, VectorClockEntry>();

  public constructor(initial?: VectorClockState) {
    if (initial) {
      for (const [replicaId, entry] of Object.entries(initial)) {
        this.entries.set(replicaId, { seq: entry.seq, hlc: entry.hlc });
      }
    }
  }

  public tick(replicaId: string, hlc: HlcStamp): VectorClockEntry {
    const current = this.entries.get(replicaId);
    const nextEntry: VectorClockEntry = { seq: (current?.seq ?? 0) + 1, hlc };
    this.entries.set(replicaId, nextEntry);
    return nextEntry;
  }

  public observe(replicaId: string, entry: VectorClockEntry): boolean {
    const current = this.entries.get(replicaId);
    if (!current || entry.seq > current.seq || compareHlcStamps(entry.hlc, current.hlc) > 0) {
      this.entries.set(replicaId, {
        seq: Math.max(current?.seq ?? 0, entry.seq),
        hlc: !current || compareHlcStamps(entry.hlc, current.hlc) > 0 ? entry.hlc : current.hlc
      });
      return true;
    }
    return false;
  }

  public merge(remote: VectorClockState): number {
    let updatedReplicas = 0;
    for (const [replicaId, remoteEntry] of Object.entries(remote)) {
      if (this.observe(replicaId, remoteEntry)) updatedReplicas += 1;
    }
    return updatedReplicas;
  }

  public compare(remote: VectorClockState): CausalRelation {
    const allReplicas = new Set<string>([...this.entries.keys(), ...Object.keys(remote)]);
    let localLessThanRemote = false;
    let localGreaterThanRemote = false;

    for (const replicaId of allReplicas) {
      if (replicaId === "__proto__" || replicaId === "constructor" || replicaId === "prototype") continue;
      const localSeq = this.entries.get(replicaId)?.seq ?? 0;
      const remoteSeq = Object.hasOwn(remote, replicaId) ? (remote[replicaId]?.seq ?? 0) : 0;
      if (localSeq < remoteSeq) localLessThanRemote = true;
      else if (localSeq > remoteSeq) localGreaterThanRemote = true;
      if (localLessThanRemote && localGreaterThanRemote) return "CONCURRENT";
    }

    if (!localLessThanRemote && !localGreaterThanRemote) return "EQUAL";
    return localLessThanRemote ? "BEFORE" : "AFTER";
  }

  public computeMissingRanges(remote: VectorClockState): readonly DivergenceDeltaRange[] {
    const missing: DivergenceDeltaRange[] = [];
    for (const [replicaId, remoteEntry] of Object.entries(remote)) {
      if (replicaId === "__proto__" || replicaId === "constructor" || replicaId === "prototype") continue;
      const localSeq = this.entries.get(replicaId)?.seq ?? 0;
      if (remoteEntry.seq > localSeq) {
        missing.push({ replicaId, remoteSeq: remoteEntry.seq, localSeq, missingFromSeq: localSeq + 1 });
      }
    }
    return missing.sort((a, b) => (a.replicaId < b.replicaId ? -1 : a.replicaId > b.replicaId ? 1 : 0));
  }

  public snapshot(): VectorClockState {
    const out: Record<string, VectorClockEntry> = Object.create(null) as Record<string, VectorClockEntry>;
    for (const key of [...this.entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const entry = this.entries.get(key);
      if (entry) out[key] = entry;
    }
    return out;
  }

  public async computeDigestHex(): Promise<Result<string, SyncConvergenceError>> {
    try {
      return ok(await digestHex("SHA-256", canonicalJson(this.snapshot())));
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "SYNC_VCLOCK_DIGEST_FAILED",
          `Failed to compute Vector Clock digest: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }
  }
}
