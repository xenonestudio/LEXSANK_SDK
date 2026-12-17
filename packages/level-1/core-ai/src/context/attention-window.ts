// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { HlcStamp } from "@lexsank/core-time";

export type MemoryTier = "L1_WORKING" | "L2_EPISODIC" | "L3_SEMANTIC";

export interface ContextSegment {
  readonly segmentId: string;
  readonly tenantId: string;
  readonly tier: MemoryTier;
  readonly zone: "SYSTEM_PINNED" | "PRIMARY_ANCHOR" | "COMPRESSED_MIDDLE" | "RECENT_HOT";
  readonly content: string;
  readonly tokenCount: number;
  readonly relevanceScore: number;
  readonly hlc: HlcStamp;
}

export interface AttentionWindowBudget {
  readonly maxTotalTokens: number;
  readonly reservedSystemTokens: number;
}

/**
 * Posicionamiento U-Shape para mitigar el fenomeno "Lost in the Middle":
 * coloca directivas de sistema y anclas primarias al inicio, resumenes al centro
 * y turnos recientes calientes al final.
 */
export class DynamicAttentionWindowAllocator {
  public allocate(
    segments: readonly ContextSegment[],
    budget: AttentionWindowBudget
  ): { ordered: readonly ContextSegment[]; usedTokens: number; droppedCount: number } {
    const pinned = segments.filter((s) => s.zone === "SYSTEM_PINNED");
    const primary = [...segments.filter((s) => s.zone === "PRIMARY_ANCHOR")].sort(
      (a, b) => b.relevanceScore - a.relevanceScore
    );
    const recent = [...segments.filter((s) => s.zone === "RECENT_HOT")].sort(
      (a, b) => a.hlc.physicalMs - b.hlc.physicalMs
    );
    const middle = [...segments.filter((s) => s.zone === "COMPRESSED_MIDDLE")].sort(
      (a, b) => b.relevanceScore - a.relevanceScore
    );

    let remaining = budget.maxTotalTokens;
    const chosenPinned: ContextSegment[] = [];
    const chosenPrimary: ContextSegment[] = [];
    const chosenMiddle: ContextSegment[] = [];
    const chosenRecent: ContextSegment[] = [];
    let droppedCount = 0;

    for (const s of pinned) {
      chosenPinned.push(s);
      remaining -= s.tokenCount;
    }

    for (const s of recent.slice().reverse()) {
      if (s.tokenCount <= remaining) {
        chosenRecent.unshift(s);
        remaining -= s.tokenCount;
      } else {
        droppedCount++;
      }
    }

    for (const s of primary) {
      if (s.tokenCount <= remaining) {
        chosenPrimary.push(s);
        remaining -= s.tokenCount;
      } else {
        droppedCount++;
      }
    }

    for (const s of middle) {
      if (s.tokenCount <= remaining) {
        chosenMiddle.push(s);
        remaining -= s.tokenCount;
      } else {
        droppedCount++;
      }
    }

    const ordered = [...chosenPinned, ...chosenPrimary, ...chosenMiddle, ...chosenRecent];
    const usedTokens = ordered.reduce((acc, s) => acc + s.tokenCount, 0);
    return { ordered, usedTokens, droppedCount };
  }
}
