// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import {
  AiError,
  type ModelDescriptor,
  type ModelProviderPort,
  type ModelRequest,
  type ModelResponse
} from "@lexsank/core-ai";
import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  computeDeterministicJitterBackoff,
  HostPacingGuard,
  type HostPacingPolicy
} from "@lexsank/core-net";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface GeminiFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export type GeminiFetchLike = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signal?: AbortSignal;
  }
) => Promise<GeminiFetchResponse>;

export interface GeminiAdapterOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly models?: readonly ModelDescriptor[];
  readonly maxRetries?: number;
  readonly defaultTimeoutMs?: number;
  readonly pacingPolicy?: HostPacingPolicy;
  readonly clock?: ClockProvider;
  readonly fetchImpl?: GeminiFetchLike;
}

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_MODELS: readonly ModelDescriptor[] = [
  {
    id: "gemini-2.5-flash",
    provider: "gemini",
    capabilities: ["text", "json", "tools", "streaming", "vision"],
    maxInputChars: 120_000,
    priority: 10
  }
];
const DEFAULT_PACING: HostPacingPolicy = {
  minIntervalMs: 25,
  maxConcurrentPerHost: 4,
  banCooldownMs: 5_000
};

export class GeminiModelAdapter implements ModelProviderPort {
  public readonly descriptors: readonly ModelDescriptor[];
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly host: string;
  private readonly maxRetries: number;
  private readonly defaultTimeoutMs: number;
  private readonly clock: ClockProvider;
  private readonly pacing: HostPacingGuard;
  private readonly fetchImpl: GeminiFetchLike;

  public constructor(options: GeminiAdapterOptions) {
    if (!options.apiKey.trim()) {
      throw new Error("Gemini apiKey must not be empty");
    }
    const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    const parsed = new URL(base);
    if (parsed.protocol !== "https:") {
      throw new Error("Gemini baseUrl must use https://");
    }
    this.apiKey = options.apiKey;
    this.baseUrl = base;
    this.host = parsed.host;
    this.descriptors = options.models ?? DEFAULT_MODELS;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.defaultTimeoutMs = Math.max(100, options.defaultTimeoutMs ?? 15_000);
    this.clock = options.clock ?? new SystemClock();
    this.pacing = new HostPacingGuard(options.pacingPolicy ?? DEFAULT_PACING, this.clock);
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as GeminiFetchLike);
  }

  public async generate(
    request: ModelRequest,
    context: ExecutionContext
  ): Promise<Result<ModelResponse, AiError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new AiError(context.signal?.aborted ? "AI_ABORTED" : "AI_INVALID_INPUT", active.error.message));
    }

    const startMs = this.clock.nowMs();
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(request.modelId)}:generateContent`;
    const body = canonicalJson({
      contents: request.messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      })),
      ...(request.maxOutputTokens !== undefined || request.temperature !== undefined
        ? {
            generationConfig: {
              ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
              ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
            }
          }
        : {})
    });

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      if (context.signal?.aborted) {
        return err(new AiError("AI_ABORTED", "Gemini request aborted", { statusCode: 499 }));
      }
      const lease = this.pacing.acquire(this.host);
      if (!lease.ok) {
        return err(new AiError("AI_RATE_LIMITED", lease.error.message, { statusCode: 429, retryable: true }));
      }

      const ac = new AbortController();
      const onAbort = (): void => ac.abort();
      context.signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ac.abort(), timeoutMs);

      try {
        const res = await this.fetchImpl(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey
          },
          body,
          signal: ac.signal
        });

        if (res.status === 429 || res.status === 503) {
          this.pacing.reportBlockSignal(this.host, 1000);
          if (attempt <= this.maxRetries) {
            const delay = computeDeterministicJitterBackoff(attempt, {
              baseDelayMs: 50,
              maxDelayMs: 500,
              jitterRatio: 0.25
            });
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
          return err(new AiError("AI_RATE_LIMITED", `Gemini returned HTTP ${res.status}`, { statusCode: res.status, retryable: true }));
        }

        if (!res.ok) {
          return err(new AiError("AI_PROVIDER_UNAVAILABLE", `Gemini returned HTTP ${res.status}`, { statusCode: res.status }));
        }

        const parsed = JSON.parse(await res.text(), safeJsonReviver) as {
          readonly candidates?: ReadonlyArray<{
            readonly content?: { readonly parts?: ReadonlyArray<{ readonly text?: string }> };
            readonly finishReason?: string;
          }>;
          readonly usageMetadata?: {
            readonly promptTokenCount?: number;
            readonly candidatesTokenCount?: number;
          };
        };

        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        return ok({
          modelId: request.modelId,
          content: text,
          toolCalls: [],
          usage: {
            inputTokens: parsed.usageMetadata?.promptTokenCount ?? 0,
            outputTokens: parsed.usageMetadata?.candidatesTokenCount ?? 0,
            latencyMs: Math.max(0, this.clock.nowMs() - startMs)
          },
          finishReason: "stop"
        });
      } catch (cause) {
        if (context.signal?.aborted) {
          return err(new AiError("AI_ABORTED", "Gemini request aborted", { statusCode: 499 }));
        }
        if (attempt <= this.maxRetries) continue;
        return err(
          new AiError(
            ac.signal.aborted ? "AI_TIMEOUT" : "AI_PROVIDER_UNAVAILABLE",
            cause instanceof Error ? cause.message : "Gemini request failed",
            { retryable: true }
          )
        );
      } finally {
        clearTimeout(timer);
        context.signal?.removeEventListener("abort", onAbort);
        lease.value();
      }
    }

    return err(new AiError("AI_PROVIDER_UNAVAILABLE", "Gemini retries exhausted", { retryable: true }));
  }
}
