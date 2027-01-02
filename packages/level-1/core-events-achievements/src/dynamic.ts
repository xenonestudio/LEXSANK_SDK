// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import { InMemoryIdempotencyStore, SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import { createEventsAchievementsError, type EventsAchievementsError } from "./errors.js";
import type { EventDefinition } from "./engine.js";

/**
 * Matches incoming domain topics against registered dynamic event definitions with per-event rate limiting.
 */
export class DynamicEventEngine {
  private readonly index = new PatternIndex<EventDefinition>(":");
  private readonly limiter: SlidingWindowRateLimiter;

  public constructor(clock: ClockProvider, maxPerWindow = 60, windowMs = 1_000) {
    this.limiter = new SlidingWindowRateLimiter({
      maxRequests: maxPerWindow,
      windowMs,
      maxEntries: 5_000,
      clock
    });
  }

  public register(def: EventDefinition): void {
    this.index.add(def.topicPattern, def);
  }

  public evaluateTopic(actorId: string, topic: string): readonly EventDefinition[] {
    const matched = this.index.match(topic);
    const out: EventDefinition[] = [];
    for (const def of matched) {
      const rate = this.limiter.consume(`${def.eventId}:${actorId}`);
      if (rate.ok) out.push(def);
    }
    return out;
  }
}

export interface GlobalEventState {
  readonly eventId: string;
  readonly progress: number;
  readonly maxProgress: number;
  readonly version: number;
  readonly completed: boolean;
  readonly hlcTimestamp: string;
  readonly stateDigestHex: string;
}

/**
 * Accumulates idempotent global/community event deltas with OCC version checks.
 */
export class GlobalEventCoordinator {
  private readonly states = new Map<string, GlobalEventState>();
  private readonly idempotency: InMemoryIdempotencyStore<GlobalEventState>;

  public constructor(private readonly hlc: BoundedHlcClock, clock: ClockProvider, ttlMs = 300_000) {
    this.idempotency = new InMemoryIdempotencyStore<GlobalEventState>({
      maxEntries: 20_000,
      defaultTtlMs: ttlMs,
      clock
    });
  }

  public async registerEvent(eventId: string, maxProgress: number): Promise<GlobalEventState> {
    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const safeMax = Math.max(1, Math.trunc(maxProgress));
    const base = { eventId, progress: 0, maxProgress: safeMax, version: 0, completed: false, hlcTimestamp };
    const stateDigestHex = await digestHex("SHA-256", canonicalJson(base));
    const state: GlobalEventState = { ...base, stateDigestHex };
    this.states.set(eventId, state);
    return state;
  }

  public getState(eventId: string): GlobalEventState | undefined {
    return this.states.get(eventId);
  }

  public async applyDelta(
    eventId: string,
    deltaAmount: number,
    expectedVersion: number,
    deltaIdempotencyKey: string
  ): Promise<Result<GlobalEventState, EventsAchievementsError>> {
    const prev = this.idempotency.get(deltaIdempotencyKey);
    if (prev !== undefined) return ok(prev);

    const current = this.states.get(eventId);
    if (current === undefined) {
      return err(createEventsAchievementsError("EVENT_NOT_FOUND", `Global event ${eventId} not found`));
    }
    if (current.completed) {
      return err(createEventsAchievementsError("EVENT_TERMINAL_STATE", `Global event ${eventId} already completed`));
    }
    if (current.version !== expectedVersion) {
      return err(createEventsAchievementsError("OCC_CONFLICT", `Expected version ${expectedVersion}, actual ${current.version}`));
    }

    const nextProgress = Math.min(current.maxProgress, current.progress + Math.max(0, Math.trunc(deltaAmount)));
    const nextVersion = current.version + 1;
    const completed = nextProgress >= current.maxProgress;
    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const base = { eventId, progress: nextProgress, maxProgress: current.maxProgress, version: nextVersion, completed, hlcTimestamp };
    const stateDigestHex = await digestHex("SHA-256", canonicalJson(base));
    const nextState: GlobalEventState = { ...base, stateDigestHex };
    this.states.set(eventId, nextState);
    this.idempotency.set(deltaIdempotencyKey, nextState);
    return ok(nextState);
  }
}

/**
 * Evaluates rolling streak-based achievement criteria deterministically.
 */
export class StreakAchievementTracker {
  private readonly history = new Map<string, number[]>();

  public recordAndEvaluate(
    actorId: string,
    metricKey: string,
    timestampMs: number,
    windowMs: number,
    requiredCount: number
  ): { readonly countInWindow: number; readonly unlocked: boolean } {
    const key = `${actorId}:${metricKey}`;
    const list = this.history.get(key) ?? [];
    list.push(timestampMs);
    const cutoff = timestampMs - Math.max(1, windowMs);
    let expired = 0;
    while (expired < list.length && list[expired]! < cutoff) expired++;
    if (expired > 0) list.splice(0, expired);
    this.history.set(key, list);
    return { countInWindow: list.length, unlocked: list.length >= requiredCount };
  }
}
