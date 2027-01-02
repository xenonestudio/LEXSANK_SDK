// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createQuestError, type QuestProgressionError } from "./errors.js";

export type XpCurveSpec =
  | { readonly kind: "linear"; readonly baseXp: number; readonly maxLevel?: number }
  | { readonly kind: "quadratic"; readonly baseXp: number; readonly maxLevel?: number }
  | { readonly kind: "tabular"; readonly thresholds: readonly number[] };

export interface XpProgress {
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
  readonly isMaxLevel: boolean;
}

export function computeXpProgress(totalXp: number, curve: XpCurveSpec): Result<XpProgress, QuestProgressionError> {
  const safeXp = Math.max(0, Math.trunc(totalXp));
  if (curve.kind === "tabular") {
    if (curve.thresholds.length === 0) {
      return err(createQuestError("INVALID_XP_CURVE", "Tabular thresholds cannot be empty"));
    }
    let level = 1;
    let prev = 0;
    for (const threshold of curve.thresholds) {
      if (safeXp < threshold) {
        return ok({
          level,
          xpIntoLevel: safeXp - prev,
          xpForNextLevel: Math.max(1, threshold - prev),
          isMaxLevel: false
        });
      }
      prev = threshold;
      level++;
    }
    return ok({ level, xpIntoLevel: safeXp - prev, xpForNextLevel: 0, isMaxLevel: true });
  }

  const base = Math.max(1, Math.trunc(curve.baseXp));
  const maxLevel = Math.max(1, Math.trunc(curve.maxLevel ?? 100));
  let level = 1;
  let remaining = safeXp;

  while (level < maxLevel) {
    const needed = curve.kind === "linear" ? level * base : level * level * base;
    if (remaining < needed) {
      return ok({ level, xpIntoLevel: remaining, xpForNextLevel: needed, isMaxLevel: false });
    }
    remaining -= needed;
    level++;
  }
  return ok({ level, xpIntoLevel: remaining, xpForNextLevel: 0, isMaxLevel: true });
}

export type ReputationTier = "hostile" | "unfriendly" | "neutral" | "friendly" | "honored" | "exalted";

export const MIN_REPUTATION = -10_000 as const;
export const MAX_REPUTATION = 10_000 as const;

export function classifyReputationTier(standing: number): ReputationTier {
  if (standing <= -5_000) return "hostile";
  if (standing <= -1_000) return "unfriendly";
  if (standing < 1_000) return "neutral";
  if (standing < 4_000) return "friendly";
  if (standing < 8_000) return "honored";
  return "exalted";
}

export class FactionReputationTracker {
  private readonly standings = new Map<string, number>();

  public addStanding(factionId: string, delta: number): { readonly standing: number; readonly tier: ReputationTier } {
    const current = this.standings.get(factionId) ?? 0;
    const next = Math.max(MIN_REPUTATION, Math.min(MAX_REPUTATION, current + Math.trunc(delta)));
    this.standings.set(factionId, next);
    return { standing: next, tier: classifyReputationTier(next) };
  }

  public getStanding(factionId: string): number {
    return this.standings.get(factionId) ?? 0;
  }

  public getTier(factionId: string): ReputationTier {
    return classifyReputationTier(this.getStanding(factionId));
  }
}

export class MasteryTracker {
  private readonly xp = new Map<string, number>();

  public constructor(
    private readonly xpPerRank = 250,
    private readonly maxRank = 20
  ) {}

  public grantXp(trackId: string, amount: number): { readonly rank: number; readonly totalXp: number } {
    const current = this.xp.get(trackId) ?? 0;
    const maxTotal = this.xpPerRank * this.maxRank;
    const next = Math.min(maxTotal, current + Math.max(0, Math.trunc(amount)));
    this.xp.set(trackId, next);
    return { rank: Math.min(this.maxRank, Math.trunc(next / Math.max(1, this.xpPerRank))), totalXp: next };
  }

  public getRank(trackId: string): number {
    const total = this.xp.get(trackId) ?? 0;
    return Math.min(this.maxRank, Math.trunc(total / Math.max(1, this.xpPerRank)));
  }
}
