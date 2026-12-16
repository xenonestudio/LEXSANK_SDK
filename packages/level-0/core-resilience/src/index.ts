// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, KernelError, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface BackoffOptions {
  readonly baseMs: number;
  readonly maxMs: number;
  readonly jitterFactor?: number;
}

export function computeBackoffMs(attempt: number, options: BackoffOptions, randomFn: () => number = Math.random): number {
  const safeAttempt = Math.max(0, attempt);
  const exp = Math.min(options.maxMs, options.baseMs * Math.pow(2, safeAttempt));
  const jitter = Math.max(0, Math.min(1, options.jitterFactor ?? 0.2));
  const delta = exp * jitter * (randomFn() * 2 - 1);
  return Math.max(0, Math.round(exp + delta));
}

export class ResilienceError extends KernelError {
  public constructor(code: string, message: string, statusCode = 500) {
    super({ code, message, statusCode });
    this.name = "ResilienceError";
  }
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<Result<void, ResilienceError>> {
  if (signal?.aborted) {
    return Promise.resolve(err(new ResilienceError("SLEEP_ABORTED", "Sleep aborted before start", 499)));
  }
  const safeMs = Math.max(0, ms);
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(err(new ResilienceError("SLEEP_ABORTED", "Sleep aborted by signal", 499)));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(ok(undefined));
    }, safeMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface IdempotencyRecord<T> {
  readonly value: T;
  readonly expiresAtMs: number;
}

export class InMemoryIdempotencyStore<T = unknown> {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly clock: ClockProvider;
  private readonly records = new Map<string, IdempotencyRecord<T>>();

  public constructor(options: { maxEntries: number; defaultTtlMs: number; clock?: ClockProvider }) {
    this.maxEntries = Math.max(1, options.maxEntries);
    this.defaultTtlMs = Math.max(1, options.defaultTtlMs);
    this.clock = options.clock ?? new SystemClock();
  }

  public get(key: string): T | undefined {
    const rec = this.records.get(key);
    if (!rec) return undefined;
    if (this.clock.nowMs() >= rec.expiresAtMs) {
      this.records.delete(key);
      return undefined;
    }
    return rec.value;
  }

  public set(key: string, value: T, ttlMs?: number): void {
    if (this.records.size >= this.maxEntries && !this.records.has(key)) {
      const oldest = this.records.keys().next().value;
      if (oldest !== undefined) this.records.delete(oldest);
    }
    this.records.set(key, {
      value,
      expiresAtMs: this.clock.nowMs() + (ttlMs ?? this.defaultTtlMs)
    });
  }

  public delete(key: string): boolean {
    return this.records.delete(key);
  }

  public pruneExpired(): number {
    const now = this.clock.nowMs();
    let removed = 0;
    for (const [k, rec] of this.records.entries()) {
      if (now >= rec.expiresAtMs) {
        this.records.delete(k);
        removed++;
      }
    }
    return removed;
  }
}

export type OutboxStatus = "pending" | "processing" | "retrying" | "delivered" | "dead_letter";

export interface OutboxItem<TPayload = unknown> {
  readonly id: string;
  readonly payload: TPayload;
  readonly status: OutboxStatus;
  readonly attempts: number;
}

export class OutboxRelay<TPayload = unknown> {
  private readonly maxEntries: number;
  private readonly items = new Map<string, OutboxItem<TPayload>>();
  private deliveredCount = 0;
  private deadLetterCount = 0;

  public constructor(options?: { maxEntries?: number }) {
    this.maxEntries = Math.max(1, options?.maxEntries ?? 1024);
  }

  public enqueue(id: string, payload: TPayload): Result<OutboxItem<TPayload>, ResilienceError> {
    const existing = this.items.get(id);
    if (!existing && this.items.size >= this.maxEntries) {
      if (this.deliveredCount > 0) {
        this.pruneDelivered();
      }
      if (this.items.size >= this.maxEntries && this.deadLetterCount > 0) {
        for (const [k, v] of this.items.entries()) {
          if (v.status === "dead_letter") {
            this.items.delete(k);
            this.deadLetterCount = Math.max(0, this.deadLetterCount - 1);
            break;
          }
        }
      }
      if (this.items.size >= this.maxEntries) {
        return err(
          new ResilienceError(
            "OUTBOX_CAPACITY_EXCEEDED",
            `OutboxRelay full (${this.maxEntries} active entries); cannot drop pending events`,
            503
          )
        );
      }
    }
    if (existing) {
      if (existing.status === "delivered") this.deliveredCount = Math.max(0, this.deliveredCount - 1);
      if (existing.status === "dead_letter") this.deadLetterCount = Math.max(0, this.deadLetterCount - 1);
    }
    const item: OutboxItem<TPayload> = { id, payload, status: "pending", attempts: 0 };
    this.items.set(id, item);
    return ok(item);
  }

  public markStatus(id: string, status: OutboxStatus, attempts?: number): OutboxItem<TPayload> | undefined {
    const current = this.items.get(id);
    if (!current) return undefined;
    if (current.status === "delivered") this.deliveredCount = Math.max(0, this.deliveredCount - 1);
    if (current.status === "dead_letter") this.deadLetterCount = Math.max(0, this.deadLetterCount - 1);
    if (status === "delivered") this.deliveredCount += 1;
    if (status === "dead_letter") this.deadLetterCount += 1;
    const updated: OutboxItem<TPayload> = {
      ...current,
      status,
      attempts: attempts ?? current.attempts
    };
    this.items.set(id, updated);
    return updated;
  }

  public get(id: string): OutboxItem<TPayload> | undefined {
    return this.items.get(id);
  }

  public pruneDelivered(): number {
    if (this.deliveredCount === 0) return 0;
    let removed = 0;
    for (const [id, item] of this.items.entries()) {
      if (item.status === "delivered") {
        this.items.delete(id);
        removed++;
      }
    }
    this.deliveredCount = 0;
    return removed;
  }
}

interface RateBucket {
  prevCount: number;
  currCount: number;
  windowStartMs: number;
}

export interface RateLimitDecision {
  readonly remaining: number;
  readonly resetAtMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly clock: ClockProvider;
  private readonly buckets = new Map<string, RateBucket>();

  public constructor(options: {
    maxRequests: number;
    windowMs: number;
    maxEntries?: number;
    clock?: ClockProvider;
  }) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(1, options.windowMs);
    this.maxEntries = Math.max(1, options.maxEntries ?? 2048);
    this.clock = options.clock ?? new SystemClock();
  }

  public consume(key: string, cost = 1): Result<RateLimitDecision, ResilienceError> {
    const safeCost = Math.max(1, Math.floor(cost));
    const now = this.clock.nowMs();
    let bucket = this.buckets.get(key);

    if (!bucket) {
      if (this.buckets.size >= this.maxEntries) {
        this.pruneExpired();
      }
      if (this.buckets.size >= this.maxEntries) {
        // Fail-closed: never evict active rate-limited buckets when table is saturated
        return err(
          new ResilienceError(
            "RATE_LIMIT_EXCEEDED",
            `Rate limiter capacity saturated (${this.maxEntries} active buckets)`,
            429
          )
        );
      }
      bucket = { prevCount: 0, currCount: 0, windowStartMs: now };
      this.buckets.set(key, bucket);
    } else {
      const elapsed = now - bucket.windowStartMs;
      if (elapsed >= this.windowMs * 2) {
        bucket.prevCount = 0;
        bucket.currCount = 0;
        bucket.windowStartMs = now;
      } else if (elapsed >= this.windowMs) {
        bucket.prevCount = bucket.currCount;
        bucket.currCount = 0;
        bucket.windowStartMs += this.windowMs;
      }
    }

    const elapsedInWindow = Math.max(0, Math.min(this.windowMs, now - bucket.windowStartMs));
    const prevWeight = (this.windowMs - elapsedInWindow) / this.windowMs;
    const effectiveCount = Math.floor(bucket.prevCount * prevWeight) + bucket.currCount;

    if (effectiveCount + safeCost > this.maxRequests) {
      return err(
        new ResilienceError(
          "RATE_LIMIT_EXCEEDED",
          `Rate limit exceeded for ${key} (${this.maxRequests}/${this.windowMs}ms)`,
          429
        )
      );
    }

    bucket.currCount += safeCost;
    const nextEffective = Math.floor(bucket.prevCount * prevWeight) + bucket.currCount;
    return ok({
      remaining: Math.max(0, this.maxRequests - nextEffective),
      resetAtMs: bucket.windowStartMs + this.windowMs
    });
  }

  public pruneExpired(): number {
    const now = this.clock.nowMs();
    let removed = 0;
    for (const [key, bucket] of this.buckets.entries()) {
      if (now - bucket.windowStartMs >= this.windowMs * 2) {
        this.buckets.delete(key);
        removed++;
      }
    }
    return removed;
  }
}
