// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { BackpressureController } from "./backpressure.js";
import type { CircuitBreakerEngine } from "./circuit-breaker.js";
import type { FlowController } from "./flow-controller.js";
import type { RateLimiter } from "./rate-limiter.js";
import type { RetryOrchestrator } from "./retry-orchestrator.js";
import { buildTenantResourceKey, ResilienceRuntimeError, type ResilienceKey } from "./types.js";

export interface ResiliencePipelineConfig {
  readonly rateLimiter: RateLimiter;
  readonly circuitBreaker: CircuitBreakerEngine;
  readonly flowController: FlowController;
  readonly backpressure: BackpressureController<string>;
  readonly retryOrchestrator: RetryOrchestrator;
}

export interface PipelineExecuteOptions {
  readonly rateLimitCost?: number;
  readonly priority?: number;
  readonly idempotencyKey?: string;
  readonly isRetryable?: (error: ResilienceRuntimeError) => boolean;
}

export class ResiliencePipeline {
  private readonly cfg: ResiliencePipelineConfig;

  public constructor(config: ResiliencePipelineConfig) {
    this.cfg = config;
  }

  public async execute<T>(
    context: ExecutionContext,
    resourceKey: ResilienceKey,
    fn: (attempt: number) => Promise<Result<T, ResilienceRuntimeError>>,
    options?: PipelineExecuteOptions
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

    const tenantResource = buildTenantResourceKey(context.tenantId, resourceKey);

    // 1. RateLimiter
    const rlRes = this.cfg.rateLimiter.consume(tenantResource, options?.rateLimitCost);
    if (!rlRes.ok) return rlRes;

    // 2. CircuitBreaker -> 3. FlowController -> 4. Backpressure -> 5. RetryOrchestrator
    return this.cfg.circuitBreaker.execute(context, resourceKey, async () => {
      const permitRes = await this.cfg.flowController.acquire(context, options?.priority ?? 0);
      if (!permitRes.ok) return permitRes;

      const permit = permitRes.value;
      let bpAdmitted = false;
      try {
        const bpRes = await this.cfg.backpressure.enqueue(context, context.correlationId);
        if (!bpRes.ok) return bpRes;
        if (!bpRes.value.accepted) {
          return err(
            new ResilienceRuntimeError(
              "BACKPRESSURE_SATURATED",
              "Request dropped by backpressure policy",
              429
            )
          );
        }
        bpAdmitted = true;

        return await this.cfg.retryOrchestrator.execute(context, fn, {
          ...(options?.idempotencyKey !== undefined ? { idempotencyKey: options.idempotencyKey } : {}),
          ...(options?.isRetryable !== undefined ? { isRetryable: options.isRetryable } : {})
        });
      } finally {
        if (bpAdmitted) {
          this.cfg.backpressure.dequeue();
        }
        permit.release();
      }
    });
  }
}
