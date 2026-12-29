// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  abortableSleep,
  computeBackoffMs,
  InMemoryIdempotencyStore
} from "@lexsank/core-resilience";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { ResilienceRuntimeError, type RetryPolicy } from "./types.js";

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<Result<void, unknown>>;

export interface RetryOrchestratorOptions {
  readonly policy: RetryPolicy;
  readonly clock?: ClockProvider;
  readonly sleepFn?: SleepFn;
  readonly randomFn?: () => number;
}

export interface RetryExecuteOptions<T> {
  readonly isRetryable?: (error: ResilienceRuntimeError) => boolean;
  readonly idempotencyKey?: string;
  readonly ttlMs?: number;
  readonly onRetry?: (attempt: number, delayMs: number, error: ResilienceRuntimeError) => void;
  readonly _typeAnchor?: T;
}

export class RetryOrchestrator {
  private readonly policy: RetryPolicy;
  private readonly clock: ClockProvider;
  private readonly sleepFn: SleepFn;
  private readonly randomFn: () => number;
  private readonly tenantRetriesUsed = new Map<string, number>();
  private readonly idempotencyStore: InMemoryIdempotencyStore<unknown>;
  private globalRetriesUsed = 0;

  public constructor(options: RetryOrchestratorOptions) {
    this.policy = options.policy;
    this.clock = options.clock ?? new SystemClock();
    this.sleepFn = options.sleepFn ?? abortableSleep;
    this.randomFn = options.randomFn ?? Math.random;
    this.idempotencyStore = new InMemoryIdempotencyStore<unknown>({
      maxEntries: this.policy.idempotencyMaxEntries ?? 1024,
      defaultTtlMs: this.policy.idempotencyTtlMs ?? 60_000,
      clock: this.clock
    });
  }

  public getTenantRetriesUsed(tenantId: string): number {
    return this.tenantRetriesUsed.get(tenantId) ?? 0;
  }

  public getGlobalRetriesUsed(): number {
    return this.globalRetriesUsed;
  }

  public resetBudgets(tenantId?: string): void {
    if (tenantId !== undefined) {
      this.tenantRetriesUsed.delete(tenantId);
      return;
    }
    this.tenantRetriesUsed.clear();
    this.globalRetriesUsed = 0;
  }

  public async execute<T>(
    context: ExecutionContext,
    fn: (attempt: number) => Promise<Result<T, ResilienceRuntimeError>>,
    options?: RetryExecuteOptions<T>
  ): Promise<Result<T, ResilienceRuntimeError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(
        new ResilienceRuntimeError(
          context.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
          ctxCheck.error.message,
          ctxCheck.error.statusCode
        )
      );
    }

    const idemKey = options?.idempotencyKey ? `${context.tenantId}::${options.idempotencyKey}` : undefined;
    if (idemKey !== undefined) {
      const cached = this.idempotencyStore.get(idemKey);
      if (cached !== undefined) {
        return ok(cached as T);
      }
    }

    const maxAttempts = Math.max(1, this.policy.maxAttempts);
    const isRetryable = options?.isRetryable ?? (() => true);
    let lastError: ResilienceRuntimeError = new ResilienceRuntimeError(
      "RETRY_EXHAUSTED",
      "All retry attempts exhausted",
      503
    );

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (context.signal?.aborted) {
        return err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Retry aborted by signal", 499));
      }

      let res: Result<T, ResilienceRuntimeError>;
      try {
        res = await fn(attempt);
      } catch (cause) {
        const msg = cause instanceof Error ? cause.message : "Unhandled retry execution error";
        res = err(new ResilienceRuntimeError("EXECUTION_FAILED", msg, 500));
      }

      if (res.ok) {
        if (idemKey !== undefined) {
          this.idempotencyStore.set(idemKey, res.value, options?.ttlMs);
        }
        return res;
      }

      lastError = res.error;
      if (!isRetryable(lastError) || attempt >= maxAttempts) {
        return err(lastError);
      }

      const tenantUsed = this.tenantRetriesUsed.get(context.tenantId) ?? 0;
      if (tenantUsed >= this.policy.retryBudgetPerTenant) {
        return err(
          new ResilienceRuntimeError(
            "RETRY_BUDGET_EXHAUSTED",
            `Retry budget exhausted for tenant ${context.tenantId}`,
            429
          )
        );
      }

      if (
        this.policy.globalRetryBudget !== undefined &&
        this.globalRetriesUsed >= this.policy.globalRetryBudget
      ) {
        return err(
          new ResilienceRuntimeError("RETRY_BUDGET_EXHAUSTED", "Global retry budget exhausted", 429)
        );
      }

      this.tenantRetriesUsed.set(context.tenantId, tenantUsed + 1);
      this.globalRetriesUsed += 1;

      const delayMs = computeBackoffMs(
        attempt - 1,
        {
          baseMs: this.policy.baseDelayMs,
          maxMs: this.policy.maxDelayMs,
          ...(this.policy.jitterFactor !== undefined ? { jitterFactor: this.policy.jitterFactor } : {})
        },
        this.randomFn
      );
      options?.onRetry?.(attempt, delayMs, lastError);

      const sleepRes = await this.sleepFn(delayMs, context.signal);
      if (!sleepRes.ok || context.signal?.aborted) {
        return err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Retry backoff sleep aborted", 499));
      }
    }

    return err(lastError);
  }
}
