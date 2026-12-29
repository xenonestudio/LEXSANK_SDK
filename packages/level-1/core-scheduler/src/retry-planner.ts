// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { computeBackoffMs } from "@lexsank/core-resilience";
import type { RetryPolicy } from "./contracts.js";

export interface RetryPlan {
  readonly shouldRetry: boolean;
  readonly delayMs: number;
  readonly nextRunAtMs: number;
}

export function planNextRetry(
  attempt: number,
  nowMs: number,
  policy: RetryPolicy,
  retryable: boolean,
  randomFn?: () => number
): RetryPlan {
  if (!retryable || attempt >= policy.maxAttempts) {
    return { shouldRetry: false, delayMs: 0, nextRunAtMs: nowMs };
  }
  const delayMs = computeBackoffMs(
    Math.max(0, attempt - 1),
    {
      baseMs: policy.baseDelayMs,
      maxMs: policy.maxDelayMs,
      ...(policy.jitterRatio !== undefined ? { jitterFactor: policy.jitterRatio } : {})
    },
    randomFn
  );
  return {
    shouldRetry: true,
    delayMs,
    nextRunAtMs: nowMs + delayMs
  };
}
