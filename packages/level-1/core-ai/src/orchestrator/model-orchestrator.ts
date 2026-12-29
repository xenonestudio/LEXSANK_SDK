// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs, SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type {
  AiCapability,
  ModelDescriptor,
  ModelProviderPort,
  ModelRequest,
  ModelResponse
} from "../contracts.js";
import { AiError } from "../errors.js";

export interface ModelOrchestratorOptions {
  readonly provider: ModelProviderPort;
  readonly clock?: ClockProvider;
  readonly maxRetriesPerModel?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly rateLimiter?: SlidingWindowRateLimiter;
}

export interface RouteRequestOptions {
  readonly requiredCapabilities: readonly AiCapability[];
  readonly maxInputChars?: number;
}

export class ModelOrchestrator {
  private readonly provider: ModelProviderPort;
  private readonly clock: ClockProvider;
  private readonly maxRetriesPerModel: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly rateLimiter: SlidingWindowRateLimiter | undefined;

  public constructor(options: ModelOrchestratorOptions) {
    this.provider = options.provider;
    this.clock = options.clock ?? new SystemClock();
    this.maxRetriesPerModel = Math.max(1, options.maxRetriesPerModel ?? 2);
    this.baseBackoffMs = Math.max(1, options.baseBackoffMs ?? 10);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 200);
    this.rateLimiter = options.rateLimiter;
  }

  public selectCandidates(options: RouteRequestOptions): readonly ModelDescriptor[] {
    const reqSet = new Set(options.requiredCapabilities);
    const minChars = options.maxInputChars ?? 0;
    return [...this.provider.descriptors]
      .filter((d) => {
        if (d.maxInputChars < minChars) return false;
        const caps = new Set(d.capabilities);
        for (const cap of reqSet) {
          if (!caps.has(cap)) return false;
        }
        return true;
      })
      .sort((a, b) => b.priority - a.priority);
  }

  public async generate(
    request: Omit<ModelRequest, "modelId">,
    route: RouteRequestOptions,
    context: ExecutionContext
  ): Promise<Result<ModelResponse, AiError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new AiError("AI_ABORTED", active.error.message, { statusCode: active.error.statusCode }));
    }

    if (this.rateLimiter) {
      const rl = this.rateLimiter.consume(context.tenantId, 1);
      if (!rl.ok) {
        return err(
          new AiError("AI_RATE_LIMITED", rl.error.message, { statusCode: 429, retryable: true })
        );
      }
    }

    const totalChars = request.messages.reduce((sum, m) => sum + m.content.length, 0);
    const candidates = this.selectCandidates({
      requiredCapabilities: route.requiredCapabilities,
      maxInputChars: Math.max(route.maxInputChars ?? 0, totalChars)
    });

    if (candidates.length === 0) {
      return err(
        new AiError("AI_NO_ELIGIBLE_MODEL", "No eligible model satisfies required capabilities", {
          statusCode: 503
        })
      );
    }

    let lastError = new AiError("AI_PROVIDER_UNAVAILABLE", "All candidate models failed", {
      statusCode: 503,
      retryable: true
    });

    for (const candidate of candidates) {
      for (let attempt = 0; attempt < this.maxRetriesPerModel; attempt++) {
        if (context.signal?.aborted) {
          return err(new AiError("AI_ABORTED", "AI orchestration aborted", { statusCode: 499 }));
        }

        const startMs = this.clock.nowMs();
        let res: Result<ModelResponse, AiError>;
        try {
          res = await this.provider.generate({ ...request, modelId: candidate.id }, context);
        } catch (cause) {
          const msg = cause instanceof Error ? cause.message : "Unhandled provider error";
          res = err(new AiError("AI_PROVIDER_UNAVAILABLE", msg, { statusCode: 503, retryable: true }));
        }

        if (res.ok) {
          const latencyMs = Math.max(0, this.clock.nowMs() - startMs);
          return {
            ok: true,
            value: {
              ...res.value,
              usage: {
                ...res.value.usage,
                latencyMs: res.value.usage.latencyMs > 0 ? res.value.usage.latencyMs : latencyMs
              }
            }
          };
        }

        lastError = res.error;
        if (!lastError.retryable) {
          return res;
        }
        if (attempt + 1 < this.maxRetriesPerModel) {
          const delay = computeBackoffMs(attempt, {
            baseMs: this.baseBackoffMs,
            maxMs: this.maxBackoffMs,
            jitterFactor: 0.1
          });
          const sleep = await abortableSleep(delay, context.signal);
          if (!sleep.ok) {
            return err(new AiError("AI_ABORTED", "Backoff interrupted by AbortSignal", { statusCode: 499 }));
          }
        }
      }
    }

    return err(lastError);
  }
}
