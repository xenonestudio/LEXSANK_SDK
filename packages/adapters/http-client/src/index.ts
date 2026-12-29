// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import {
  computeDeterministicJitterBackoff,
  HostPacingGuard,
  type HostPacingPolicy
} from "@lexsank/core-net";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class HttpClientError extends KernelError {
  public constructor(
    code: "HTTP_INSECURE_URL" | "HTTP_ABORTED" | "HTTP_TIMEOUT" | "HTTP_RATE_LIMITED" | "HTTP_ERROR",
    message: string,
    statusCode = 500
  ) {
    super({ code, message, statusCode });
  }
}

export interface HttpFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export type HttpFetchLike = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  }
) => Promise<HttpFetchResponse>;

export interface HttpRequestSpec {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
}

export interface ResilientHttpClientOptions {
  readonly allowInsecureLocalhost?: boolean;
  readonly defaultTimeoutMs?: number;
  readonly pacingPolicy?: HostPacingPolicy;
  readonly clock?: ClockProvider;
  readonly fetchImpl?: HttpFetchLike;
}

const DEFAULT_PACING: HostPacingPolicy = {
  minIntervalMs: 0,
  maxConcurrentPerHost: 16,
  banCooldownMs: 3_000
};

function isAllowedUrl(urlStr: string, allowInsecureLocalhost: boolean): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol === "https:") return true;
    return (
      allowInsecureLocalhost &&
      u.protocol === "http:" &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

export class ResilientHttpClient {
  private readonly allowInsecureLocalhost: boolean;
  private readonly defaultTimeoutMs: number;
  private readonly pacing: HostPacingGuard;
  private readonly fetchImpl: HttpFetchLike;
  private readonly inFlightGets = new Map<string, Promise<Result<unknown, HttpClientError>>>();

  public constructor(options: ResilientHttpClientOptions = {}) {
    this.allowInsecureLocalhost = options.allowInsecureLocalhost ?? false;
    this.defaultTimeoutMs = Math.max(100, options.defaultTimeoutMs ?? 10_000);
    this.pacing = new HostPacingGuard(options.pacingPolicy ?? DEFAULT_PACING, options.clock ?? new SystemClock());
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as HttpFetchLike);
  }

  public async request<T>(
    spec: HttpRequestSpec,
    ctx: ExecutionContext
  ): Promise<Result<T, HttpClientError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new HttpClientError(ctx.signal?.aborted ? "HTTP_ABORTED" : "HTTP_ERROR", active.error.message, active.error.statusCode));
    }
    if (!isAllowedUrl(spec.url, this.allowInsecureLocalhost)) {
      return err(new HttpClientError("HTTP_INSECURE_URL", "Only https:// URLs are allowed", 400));
    }

    const method = spec.method ?? "GET";
    if (method === "GET") {
      const coalesceKey = `${ctx.tenantId}:GET:${spec.url}`;
      const existing = this.inFlightGets.get(coalesceKey);
      if (existing) {
        return (await existing) as Result<T, HttpClientError>;
      }
      const p = this.executeRequest<T>(method, spec, ctx);
      this.inFlightGets.set(coalesceKey, p);
      try {
        return await p;
      } finally {
        this.inFlightGets.delete(coalesceKey);
      }
    }

    return this.executeRequest<T>(method, spec, ctx);
  }

  private async executeRequest<T>(
    method: string,
    spec: HttpRequestSpec,
    ctx: ExecutionContext
  ): Promise<Result<T, HttpClientError>> {
    const host = new URL(spec.url).host;
    const maxRetries = Math.max(0, spec.maxRetries ?? 1);
    const timeoutMs = spec.timeoutMs ?? this.defaultTimeoutMs;
    const serializedBody = spec.body !== undefined ? canonicalJson(spec.body) : undefined;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      if (ctx.signal?.aborted) {
        return err(new HttpClientError("HTTP_ABORTED", "Request aborted", 499));
      }
      const lease = this.pacing.acquire(host);
      if (!lease.ok) {
        return err(new HttpClientError("HTTP_RATE_LIMITED", lease.error.message, 429));
      }

      const ac = new AbortController();
      const onAbort = (): void => ac.abort();
      ctx.signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => ac.abort(), timeoutMs);

      try {
        const headers: Record<string, string> = {
          Accept: "application/json",
          "X-Tenant-Id": ctx.tenantId,
          "X-Correlation-Id": ctx.correlationId,
          ...(serializedBody !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(spec.idempotencyKey ? { "Idempotency-Key": spec.idempotencyKey } : {}),
          ...(spec.headers ?? {})
        };
        const init: {
          readonly method: string;
          readonly headers: Readonly<Record<string, string>>;
          body?: string;
          readonly signal: AbortSignal;
        } = { method, headers, signal: ac.signal };
        if (serializedBody !== undefined) init.body = serializedBody;

        const res = await this.fetchImpl(spec.url, init);
        if ((res.status === 429 || res.status === 503) && attempt <= maxRetries) {
          const delay = computeDeterministicJitterBackoff(attempt, { baseDelayMs: 25, maxDelayMs: 250, jitterRatio: 0.25 });
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        if (!res.ok) {
          return err(new HttpClientError("HTTP_ERROR", `HTTP ${res.status}`, res.status));
        }
        const text = await res.text();
        const data = text ? (JSON.parse(text, safeJsonReviver) as T) : (null as T);
        return ok(data);
      } catch (cause) {
        if (ctx.signal?.aborted) {
          return err(new HttpClientError("HTTP_ABORTED", "Request aborted", 499));
        }
        if (attempt <= maxRetries) continue;
        return err(
          new HttpClientError(
            ac.signal.aborted ? "HTTP_TIMEOUT" : "HTTP_ERROR",
            cause instanceof Error ? cause.message : "HTTP request failed",
            ac.signal.aborted ? 504 : 502
          )
        );
      } finally {
        clearTimeout(timer);
        ctx.signal?.removeEventListener("abort", onAbort);
        lease.value();
      }
    }

    return err(new HttpClientError("HTTP_ERROR", "Retries exhausted", 502));
  }
}
