// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";

export interface WalFrame {
  readonly lsn: number;
  readonly tenantId: string;
  readonly hlc: HlcStamp;
  readonly operation: "UPSERT" | "DELETE_TOMBSTONE" | "CHECKPOINT";
  readonly payloadJson: string;
  readonly frameHashHex: string;
}

export class TenantWriteAheadLogEngine {
  readonly #frames: WalFrame[] = [];
  readonly #hlc: BoundedHlcClock;
  #nextLsn = 1;

  constructor(public readonly tenantId: string, nodeId: string, clock?: ClockProvider) {
    this.#hlc = new BoundedHlcClock(nodeId, clock);
  }

  public async append(
    operation: WalFrame["operation"],
    payload: unknown
  ): Promise<WalFrame> {
    const lsn = this.#nextLsn++;
    const hlc = this.#hlc.now();
    const payloadJson = canonicalJson(payload);
    const frameHashHex = await digestHex(
      "SHA-256",
      canonicalJson({ lsn, tenantId: this.tenantId, hlc, operation, payloadJson })
    );
    const frame: WalFrame = Object.freeze({
      lsn,
      tenantId: this.tenantId,
      hlc,
      operation,
      payloadJson,
      frameHashHex,
    });
    this.#frames.push(frame);
    return frame;
  }

  public getFrames(sinceLsn = 0): readonly WalFrame[] {
    return this.#frames.filter((f) => f.lsn > sinceLsn);
  }

  public async computeMerkleRootHex(): Promise<string> {
    if (this.#frames.length === 0) {
      return digestHex("SHA-256", `empty:${this.tenantId}`);
    }
    let level = this.#frames.map((f) => f.frameHashHex);
    while (level.length > 1) {
      const next: string[] = [];
      for (let i = 0; i < level.length; i += 2) {
        const left = level[i]!;
        const right = level[i + 1] ?? left;
        next.push(await digestHex("SHA-256", `${left}:${right}`));
      }
      level = next;
    }
    return level[0]!;
  }
}

export interface TombstoneEntry {
  readonly key: string;
  readonly deletedAtHlc: HlcStamp;
}

export class CausalCrdtTombstoneCompactor {
  /**
   * Poda tombstones estrictamente por debajo de la frontera global de estabilidad
   * (stableWatermarkMs) para evitar resurreccion de datos eliminados.
   */
  public compact(
    tombstones: readonly TombstoneEntry[],
    stableWatermarkMs: number
  ): { kept: TombstoneEntry[]; purgedCount: number } {
    const kept: TombstoneEntry[] = [];
    let purgedCount = 0;
    for (const t of tombstones) {
      if (t.deletedAtHlc.physicalMs < stableWatermarkMs) {
        purgedCount++;
      } else {
        kept.push(t);
      }
    }
    return { kept, purgedCount };
  }
}
