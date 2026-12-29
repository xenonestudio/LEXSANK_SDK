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
import { HostPacingGuard, type HostPacingPolicy } from "@lexsank/core-net";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface OllamaFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export type OllamaFetchLike = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signal?: AbortSignal;
  }
) => Promise<OllamaFetchResponse>;

export interface OllamaAdapterOptions {
  readonly baseUrl?: string;
  readonly models?: readonly ModelDescriptor[];
  readonly defaultTimeoutMs?: number;
  readonly pacingPolicy?: HostPacingPolicy;
  readonly clock?: ClockProvider;
  readonly fetchImpl?: OllamaFetchLike;
}

const DEFAULT_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_MODELS: readonly ModelDescriptor[] = [
  {
    id: "llama3.2",
    provider: "ollama",
    capabilities: ["text", "json"],
    maxInputChars: 32_000,
    priority: 5
  }
];
const DEFAULT_PACING: HostPacingPolicy = {
  minIntervalMs: 5,
  maxConcurrentPerHost: 2,
  banCooldownMs: 2_000
};

function isAllowedOllamaUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === "https:") return true;
    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}

export class OllamaModelAdapter implements ModelProviderPort {
  public readonly descriptors: readonly ModelDescriptor[];
  private readonly baseUrl: string;
  private readonly host: string;
  private readonly defaultTimeoutMs: number;
  private readonly clock: ClockProvider;
  private readonly pacing: HostPacingGuard;
  private readonly fetchImpl: OllamaFetchLike;

  public constructor(options: OllamaAdapterOptions = {}) {
    const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    if (!isAllowedOllamaUrl(base)) {
      throw new Error("Ollama baseUrl must use https:// or local 127.0.0.1/localhost");
    }
    this.baseUrl = base;
    this.host = new URL(base).host;
    this.descriptors = options.models ?? DEFAULT_MODELS;
    this.defaultTimeoutMs = Math.max(100, options.defaultTimeoutMs ?? 30_000);
    this.clock = options.clock ?? new SystemClock();
    this.pacing = new HostPacingGuard(options.pacingPolicy ?? DEFAULT_PACING, this.clock);
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as OllamaFetchLike);
  }

  public async generate(
    request: ModelRequest,
    context: ExecutionContext
  ): Promise<Result<ModelResponse, AiError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new AiError(context.signal?.aborted ? "AI_ABORTED" : "AI_INVALID_INPUT", active.error.message));
    }
    const lease = this.pacing.acquire(this.host);
    if (!lease.ok) {
      return err(new AiError("AI_RATE_LIMITED", lease.error.message, { statusCode: 429, retryable: true }));
    }

    const startMs = this.clock.nowMs();
    const ac = new AbortController();
    const onAbort = (): void => ac.abort();
    context.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), request.timeoutMs ?? this.defaultTimeoutMs);

    try {
      const body = canonicalJson({
        model: request.modelId,
        stream: false,
        messages: request.messages.map((m) => ({ role: m.role, content: m.content }))
      });
      const res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: ac.signal
      });
      if (!res.ok) {
        return err(new AiError("AI_PROVIDER_UNAVAILABLE", `Ollama returned HTTP ${res.status}`, { statusCode: res.status, retryable: res.status >= 500 }));
      }
      const parsed = JSON.parse(await res.text(), safeJsonReviver) as {
        readonly message?: { readonly content?: string };
        readonly prompt_eval_count?: number;
        readonly eval_count?: number;
      };
      return ok({
        modelId: request.modelId,
        content: parsed.message?.content ?? "",
        toolCalls: [],
        usage: {
          inputTokens: parsed.prompt_eval_count ?? 0,
          outputTokens: parsed.eval_count ?? 0,
          latencyMs: Math.max(0, this.clock.nowMs() - startMs)
        },
        finishReason: "stop"
      });
    } catch (cause) {
      if (context.signal?.aborted) {
        return err(new AiError("AI_ABORTED", "Ollama request aborted", { statusCode: 499 }));
      }
      return err(
        new AiError(
          ac.signal.aborted ? "AI_TIMEOUT" : "AI_PROVIDER_UNAVAILABLE",
          cause instanceof Error ? cause.message : "Ollama request failed",
          { retryable: true }
        )
      );
    } finally {
      clearTimeout(timer);
      context.signal?.removeEventListener("abort", onAbort);
      lease.value();
    }
  }
}
