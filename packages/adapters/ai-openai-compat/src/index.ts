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

export interface OpenAiFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export type OpenAiFetchLike = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signal?: AbortSignal;
  }
) => Promise<OpenAiFetchResponse>;

export interface OpenAiCompatOptions {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly providerName?: string;
  readonly models?: readonly ModelDescriptor[];
  readonly maxRetries?: number;
  readonly defaultTimeoutMs?: number;
  readonly pacingPolicy?: HostPacingPolicy;
  readonly clock?: ClockProvider;
  readonly fetchImpl?: OpenAiFetchLike;
}

const DEFAULT_PACING: HostPacingPolicy = {
  minIntervalMs: 25,
  maxConcurrentPerHost: 4,
  banCooldownMs: 5_000
};

function isAllowedBaseUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
  } catch {
    return false;
  }
}

export class OpenAiCompatModelAdapter implements ModelProviderPort {
  public readonly descriptors: readonly ModelDescriptor[];
  private readonly baseUrl: string;
  private readonly host: string;
  private readonly apiKey?: string;
  private readonly maxRetries: number;
  private readonly defaultTimeoutMs: number;
  private readonly clock: ClockProvider;
  private readonly pacing: HostPacingGuard;
  private readonly fetchImpl: OpenAiFetchLike;

  public constructor(options: OpenAiCompatOptions) {
    const base = options.baseUrl.replace(/\/+$/, "");
    if (!isAllowedBaseUrl(base)) {
      throw new Error("OpenAI-compat baseUrl must use https:// or local 127.0.0.1/localhost");
    }
    this.baseUrl = base;
    this.host = new URL(base).host;
    if (options.apiKey) this.apiKey = options.apiKey;
    this.descriptors = options.models ?? [
      {
        id: "default-chat",
        provider: options.providerName ?? "openai-compat",
        capabilities: ["text", "json"],
        maxInputChars: 64_000,
        priority: 8
      }
    ];
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.defaultTimeoutMs = Math.max(100, options.defaultTimeoutMs ?? 15_000);
    this.clock = options.clock ?? new SystemClock();
    this.pacing = new HostPacingGuard(options.pacingPolicy ?? DEFAULT_PACING, this.clock);
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as OpenAiFetchLike);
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
    const url = `${this.baseUrl}/v1/chat/completions`;
    const body = canonicalJson({
      model: request.modelId,
      messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxOutputTokens !== undefined ? { max_tokens: request.maxOutputTokens } : {})
    });

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      if (context.signal?.aborted) {
        return err(new AiError("AI_ABORTED", "Request aborted", { statusCode: 499 }));
      }
      const lease = this.pacing.acquire(this.host);
      if (!lease.ok) {
        return err(new AiError("AI_RATE_LIMITED", lease.error.message, { statusCode: 429, retryable: true }));
      }

      const ac = new AbortController();
      const onAbort = (): void => ac.abort();
      context.signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ac.abort(), request.timeoutMs ?? this.defaultTimeoutMs);

      try {
        const res = await this.fetchImpl(url, { method: "POST", headers, body, signal: ac.signal });
        if (res.status === 429 || res.status === 503) {
          this.pacing.reportBlockSignal(this.host, 1000);
          if (attempt <= this.maxRetries) {
            const delay = computeDeterministicJitterBackoff(attempt, { baseDelayMs: 50, maxDelayMs: 500, jitterRatio: 0.25 });
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
          return err(new AiError("AI_RATE_LIMITED", `Provider returned HTTP ${res.status}`, { statusCode: res.status, retryable: true }));
        }
        if (!res.ok) {
          return err(new AiError("AI_PROVIDER_UNAVAILABLE", `Provider returned HTTP ${res.status}`, { statusCode: res.status }));
        }
        const parsed = JSON.parse(await res.text(), safeJsonReviver) as {
          readonly choices?: ReadonlyArray<{ readonly message?: { readonly content?: string } }>;
          readonly usage?: { readonly prompt_tokens?: number; readonly completion_tokens?: number };
        };
        return ok({
          modelId: request.modelId,
          content: parsed.choices?.[0]?.message?.content ?? "",
          toolCalls: [],
          usage: {
            inputTokens: parsed.usage?.prompt_tokens ?? 0,
            outputTokens: parsed.usage?.completion_tokens ?? 0,
            latencyMs: Math.max(0, this.clock.nowMs() - startMs)
          },
          finishReason: "stop"
        });
      } catch (cause) {
        if (context.signal?.aborted) {
          return err(new AiError("AI_ABORTED", "Request aborted", { statusCode: 499 }));
        }
        if (attempt <= this.maxRetries) continue;
        return err(
          new AiError(
            ac.signal.aborted ? "AI_TIMEOUT" : "AI_PROVIDER_UNAVAILABLE",
            cause instanceof Error ? cause.message : "OpenAI-compat request failed",
            { retryable: true }
          )
        );
      } finally {
        clearTimeout(timer);
        context.signal?.removeEventListener("abort", onAbort);
        lease.value();
      }
    }
    return err(new AiError("AI_PROVIDER_UNAVAILABLE", "Retries exhausted", { retryable: true }));
  }
}
