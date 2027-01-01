// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import { createEventsAchievementsError, type EventsAchievementsError } from "./errors.js";

export const EVENTS_ACHIEVEMENTS_SCHEMA_VERSION = 1 as const;

export type EventScope = "dynamic" | "temporal" | "global";
export type EventLifecycleState = "scheduled" | "active" | "paused" | "completed" | "expired" | "cancelled";

export interface EventWindow {
  readonly startsAtMs: number;
  readonly endsAtMs: number;
}

export interface EventDefinition {
  readonly schemaVersion: typeof EVENTS_ACHIEVEMENTS_SCHEMA_VERSION;
  readonly eventId: string;
  readonly scope: EventScope;
  readonly topicPattern: string;
  readonly title: string;
  readonly window?: EventWindow;
  readonly maxGlobalProgress?: number;
}

export interface UnlockReceipt {
  readonly achievementId: string;
  readonly actorId: string;
  readonly hlcTimestamp: string;
  readonly receiptDigestHex: string;
}

export class TemporalEventScheduler {
  evaluateWindow(def: EventDefinition, nowMs: number): EventLifecycleState {
    if (def.window === undefined) return "active";
    if (nowMs < def.window.startsAtMs) return "scheduled";
    if (nowMs > def.window.endsAtMs) return "expired";
    return "active";
  }

  matchesTopic(def: EventDefinition, topic: string): boolean {
    return matchesPattern(def.topicPattern, topic);
  }
}

export class AchievementUnlockLedger {
  private readonly unlocked = new Map<string, UnlockReceipt>();
  private readonly idempotency: InMemoryIdempotencyStore<UnlockReceipt>;
  private readonly equippedTitles = new Map<string, string>();

  constructor(private readonly hlc: BoundedHlcClock, clock: ClockProvider, ttlMs = 300_000) {
    this.idempotency = new InMemoryIdempotencyStore<UnlockReceipt>({
      maxEntries: 20_000,
      defaultTtlMs: ttlMs,
      clock
    });
  }

  async unlock(actorId: string, achievementId: string, idempotencyKey: string): Promise<UnlockReceipt> {
    const existing = this.idempotency.get(idempotencyKey);
    if (existing !== undefined) return existing;
    const key = `${actorId}:${achievementId}`;
    const already = this.unlocked.get(key);
    if (already !== undefined) return already;

    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const receiptDigestHex = await digestHex("SHA-256", canonicalJson({ actorId, achievementId, hlcTimestamp }));
    const receipt: UnlockReceipt = { achievementId, actorId, hlcTimestamp, receiptDigestHex };
    this.unlocked.set(key, receipt);
    this.idempotency.set(idempotencyKey, receipt);
    return receipt;
  }

  isUnlocked(actorId: string, achievementId: string): boolean {
    return this.unlocked.has(`${actorId}:${achievementId}`);
  }

  equipTitle(actorId: string, titleId: string, requiredAchievementId: string): Result<void, EventsAchievementsError> {
    if (!this.isUnlocked(actorId, requiredAchievementId)) {
      return err(createEventsAchievementsError("TITLE_NOT_UNLOCKED", `Achievement ${requiredAchievementId} required for title ${titleId}`));
    }
    this.equippedTitles.set(actorId, titleId);
    return ok(undefined);
  }

  getEquippedTitle(actorId: string): string | undefined {
    return this.equippedTitles.get(actorId);
  }
}
