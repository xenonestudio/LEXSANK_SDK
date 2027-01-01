// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex, zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";

export const NET_SYNC_SCHEMA_VERSION = 1 as const;

export type SyncMode = "lockstep" | "rollback" | "authoritative";

export interface NetSyncError {
  readonly code: "DESYNC_DETECTED" | "WINDOW_EXCEEDED" | "SNAPSHOT_NOT_FOUND" | "INVALID_TICK";
  readonly message: string;
}

export interface TickInputFrame<TPayload = unknown> {
  readonly schemaVersion: typeof NET_SYNC_SCHEMA_VERSION;
  readonly sessionId: string;
  readonly tick: number;
  readonly peerId: string;
  readonly payload: TPayload;
}

export class FixedTickScheduler {
  private readonly stepMs: number;
  private accumulatorMs = 0;
  private tick = 0;

  public constructor(tickRateHz = 60) {
    this.stepMs = 1000 / Math.max(1, tickRateHz);
  }

  public advance(deltaMs: number, maxSubsteps = 8): number {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
    this.accumulatorMs += deltaMs;
    let steps = 0;
    while (this.accumulatorMs >= this.stepMs && steps < maxSubsteps) {
      this.accumulatorMs -= this.stepMs;
      this.tick += 1;
      steps += 1;
    }
    return steps;
  }

  public currentTick(): number {
    return this.tick;
  }
}

export interface StateSnapshotEntry {
  readonly tick: number;
  readonly bytes: Uint8Array;
  readonly checksumHex: string;
}

export class SnapshotRingStore {
  private readonly capacity: number;
  private readonly entries = new Map<number, StateSnapshotEntry>();
  private readonly order: number[] = [];
  private orderHead = 0;

  public constructor(capacity = 64) {
    this.capacity = Math.max(1, capacity);
  }

  public async save(tick: number, bytes: Uint8Array): Promise<Result<StateSnapshotEntry, NetSyncError>> {
    if (!Number.isInteger(tick) || tick < 0) {
      return err({ code: "INVALID_TICK", message: "Tick must be a non-negative integer." });
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const checksumHex = await digestHex("SHA-256", copy);
    const entry: StateSnapshotEntry = { tick, bytes: copy, checksumHex };

    const existing = this.entries.get(tick);
    if (existing) zeroize(existing.bytes);
    else this.order.push(tick);
    this.entries.set(tick, entry);

    while (this.order.length - this.orderHead > this.capacity) {
      const oldest = this.order[this.orderHead++];
      if (oldest !== undefined) {
        const evicted = this.entries.get(oldest);
        if (evicted) zeroize(evicted.bytes);
        this.entries.delete(oldest);
      }
    }
    if (this.orderHead >= 64 && this.orderHead * 2 >= this.order.length) {
      this.order.splice(0, this.orderHead);
      this.orderHead = 0;
    }
    return ok(entry);
  }

  public get(tick: number): Result<StateSnapshotEntry, NetSyncError> {
    const entry = this.entries.get(tick);
    if (!entry) return err({ code: "SNAPSHOT_NOT_FOUND", message: `No snapshot for tick ${tick}.` });
    return ok(entry);
  }

  public verifyChecksum(tick: number, remoteChecksumHex: string): Result<boolean, NetSyncError> {
    const res = this.get(tick);
    if (!res.ok) return res;
    const match = timingSafeEqualHex(res.value.checksumHex, remoteChecksumHex);
    if (!match) {
      return err({ code: "DESYNC_DETECTED", message: `State checksum mismatch at tick ${tick}.` });
    }
    return ok(true);
  }

  public dispose(): void {
    for (const entry of this.entries.values()) zeroize(entry.bytes);
    this.entries.clear();
    this.order.length = 0;
    this.orderHead = 0;
  }
}

export async function computeCanonicalStateDigest(state: unknown): Promise<string> {
  return digestHex("SHA-256", canonicalJson(state));
}
