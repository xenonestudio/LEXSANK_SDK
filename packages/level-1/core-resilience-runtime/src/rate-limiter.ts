// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import {
  buildCanonicalKey,
  ResilienceRuntimeError,
  type RateLimitDecision,
  type RateLimitPolicy,
  type ResilienceKey
} from "./types.js";

interface TokenBucketState {
  tokens: number;
  lastRefillMs: number;
}

interface SlidingWindowState {
  timestamps: number[];
}

export interface RateLimiterOptions {
  readonly policy: RateLimitPolicy;
  readonly clock?: ClockProvider;
}

export class RateLimiter {
  private readonly policy: RateLimitPolicy;
  private readonly clock: ClockProvider;
  private readonly maxBuckets: number;
  private readonly tokenBuckets = new Map<string, TokenBucketState>();
  private readonly slidingWindows = new Map<string, SlidingWindowState>();

  public constructor(options: RateLimiterOptions) {
    this.policy = options.policy;
    this.clock = options.clock ?? new SystemClock();
    this.maxBuckets = Math.max(1, options.policy.maxBuckets ?? 4096);
  }

  public check(key: ResilienceKey, cost?: number): RateLimitDecision {
    const canonical = buildCanonicalKey(key);
    const safeCost = Math.max(1, cost ?? this.policy.costPerRequest ?? 1);
    return this.policy.algorithm === "TOKEN_BUCKET"
      ? this.consumeTokenBucket(canonical, safeCost)
      : this.consumeSlidingWindow(canonical, safeCost);
  }

  public consume(key: ResilienceKey, cost?: number): Result<RateLimitDecision, ResilienceRuntimeError> {
    const decision = this.check(key, cost);
    if (!decision.allowed) {
      return err(
        new ResilienceRuntimeError(
          "RATE_LIMIT_EXCEEDED",
          `Rate limit exceeded (retryAfterMs=${decision.retryAfterMs})`,
          429,
          { retryAfterMs: decision.retryAfterMs, resetAtMs: decision.resetAtMs }
        )
      );
    }
    return ok(decision);
  }

  private consumeTokenBucket(key: string, cost: number): RateLimitDecision {
    const now = this.clock.nowMs();
    const capacity = Math.max(1, this.policy.capacity);
    const refillPerMs = Math.max(0.0001, this.policy.refillRatePerSec / 1000);

    let bucket = this.tokenBuckets.get(key);
    if (!bucket) {
      if (this.tokenBuckets.size >= this.maxBuckets) {
        const oldestKey = this.tokenBuckets.keys().next().value;
        if (oldestKey !== undefined) this.tokenBuckets.delete(oldestKey);
      }
      bucket = { tokens: capacity, lastRefillMs: now };
      this.tokenBuckets.set(key, bucket);
    } else if (now > bucket.lastRefillMs) {
      const elapsedMs = now - bucket.lastRefillMs;
      bucket.tokens = Math.min(capacity, bucket.tokens + elapsedMs * refillPerMs);
      bucket.lastRefillMs = now;
    }

    if (bucket.tokens < cost) {
      const deficit = cost - bucket.tokens;
      const retryAfterMs = Math.ceil(deficit / refillPerMs);
      return {
        allowed: false,
        remaining: Math.floor(bucket.tokens),
        resetAtMs: now + retryAfterMs,
        retryAfterMs: Math.max(0, retryAfterMs)
      };
    }

    bucket.tokens -= cost;
    const msToFull = Math.ceil((capacity - bucket.tokens) / refillPerMs);
    return {
      allowed: true,
      remaining: Math.floor(bucket.tokens),
      resetAtMs: now + Math.max(0, msToFull),
      retryAfterMs: 0
    };
  }

  private consumeSlidingWindow(key: string, cost: number): RateLimitDecision {
    const now = this.clock.nowMs();
    const windowMs = Math.max(1, this.policy.windowMs);
    const capacity = Math.max(1, this.policy.capacity);
    const cutoff = now - windowMs;

    let state = this.slidingWindows.get(key);
    if (!state) {
      if (this.slidingWindows.size >= this.maxBuckets) {
        const oldestKey = this.slidingWindows.keys().next().value;
        if (oldestKey !== undefined) this.slidingWindows.delete(oldestKey);
      }
      state = { timestamps: [] };
      this.slidingWindows.set(key, state);
    }

    let firstValid = 0;
    while (firstValid < state.timestamps.length) {
      const ts = state.timestamps[firstValid];
      if (ts !== undefined && ts > cutoff) break;
      firstValid++;
    }
    if (firstValid > 0) {
      state.timestamps.splice(0, firstValid);
    }

    if (state.timestamps.length + cost > capacity) {
      const neededToDrop = state.timestamps.length + cost - capacity;
      const releaseTs = state.timestamps[Math.min(neededToDrop - 1, state.timestamps.length - 1)] ?? now;
      const retryAfterMs = Math.max(0, releaseTs + windowMs - now);
      const oldestTs = state.timestamps[0] ?? now;
      return {
        allowed: false,
        remaining: Math.max(0, capacity - state.timestamps.length),
        resetAtMs: oldestTs + windowMs,
        retryAfterMs
      };
    }

    for (let i = 0; i < cost; i++) {
      state.timestamps.push(now);
    }

    const oldestTs = state.timestamps[0] ?? now;
    return {
      allowed: true,
      remaining: Math.max(0, capacity - state.timestamps.length),
      resetAtMs: oldestTs + windowMs,
      retryAfterMs: 0
    };
  }
}
