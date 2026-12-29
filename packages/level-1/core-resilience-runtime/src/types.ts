// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { KernelError, type EventEnvelope } from "@lexsank/core-kernel";

export type ResilienceErrorCode =
  | "CONTEXT_ABORTED"
  | "INVALID_CONTEXT"
  | "INVALID_POLICY"
  | "CIRCUIT_OPEN"
  | "HALF_OPEN_PROBE_LIMIT"
  | "BULKHEAD_SATURATED"
  | "QUEUE_TIMEOUT"
  | "BACKPRESSURE_SATURATED"
  | "RETRY_EXHAUSTED"
  | "RETRY_BUDGET_EXHAUSTED"
  | "RATE_LIMIT_EXCEEDED"
  | "EXECUTION_FAILED";

export class ResilienceRuntimeError extends KernelError {
  public readonly resilienceCode: ResilienceErrorCode;

  public constructor(
    code: ResilienceErrorCode,
    message: string,
    statusCode = 503,
    details?: Record<string, unknown>
  ) {
    super(details ? { code, message, statusCode, details } : { code, message, statusCode });
    this.name = "ResilienceRuntimeError";
    this.resilienceCode = code;
  }
}

export type ResilienceEventSink = (event: EventEnvelope<Record<string, unknown>>) => void;

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerPolicy {
  readonly failureThreshold: number;
  readonly successThreshold: number;
  readonly rollingWindowMs: number;
  readonly openDurationMs: number;
  readonly halfOpenMaxProbes: number;
}

export type FairnessStrategy = "FIFO" | "PRIORITY" | "TENANT_FAIR";

export interface FlowControlPolicy {
  readonly maxConcurrent: number;
  readonly maxQueueDepth: number;
  readonly queueTimeoutMs: number;
  readonly fairnessStrategy: FairnessStrategy;
}

export interface FlowPermit {
  readonly tenantId: string;
  readonly priority: number;
  readonly acquiredAtMs: number;
  release(): void;
}

export type BackpressureStrategy =
  | "DROP_OLDEST"
  | "DROP_NEWEST"
  | "REJECT_FAST"
  | "THROTTLE_PRODUCER";

export interface BackpressurePolicy {
  readonly maxCapacity: number;
  readonly highWatermark: number;
  readonly lowWatermark: number;
  readonly strategy: BackpressureStrategy;
}

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterFactor?: number;
  readonly retryBudgetPerTenant: number;
  readonly globalRetryBudget?: number;
  readonly idempotencyTtlMs?: number;
  readonly idempotencyMaxEntries?: number;
}

export type RateLimitAlgorithm = "TOKEN_BUCKET" | "SLIDING_WINDOW";

export interface RateLimitPolicy {
  readonly algorithm: RateLimitAlgorithm;
  readonly capacity: number;
  readonly refillRatePerSec: number;
  readonly windowMs: number;
  readonly costPerRequest?: number;
  readonly maxBuckets?: number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAtMs: number;
  readonly retryAfterMs: number;
}

export type ResilienceKey = string | Readonly<Record<string, unknown>>;

export function buildCanonicalKey(key: ResilienceKey): string {
  return typeof key === "string" ? key : canonicalJson(key);
}

export function buildTenantResourceKey(tenantId: string, resourceKey: ResilienceKey): string {
  return canonicalJson({ resourceKey, tenantId });
}
