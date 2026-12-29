// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, type ExecutionContext } from "@lexsank/core-kernel";
import { HostPacingGuard, type HostPacingPolicy } from "@lexsank/core-net";
import type {
  OtlpExportPayload,
  TelemetryDispatchResult,
  TelemetryTransportPort
} from "@lexsank/core-telemetry";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
}

export type FetchLike = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signal?: AbortSignal;
  }
) => Promise<FetchResponseLike>;

export interface OtlpHttpAdapterOptions {
  readonly endpointUrl: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly allowInsecureLocalhost?: boolean;
  readonly pacingPolicy?: HostPacingPolicy;
  readonly clock?: ClockProvider;
  readonly fetchImpl?: FetchLike;
}

const DEFAULT_PACING: HostPacingPolicy = {
  minIntervalMs: 10,
  maxConcurrentPerHost: 4,
  banCooldownMs: 5_000
};

function isAllowedEndpoint(urlStr: string, allowInsecureLocalhost: boolean): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === "https:") return true;
    if (
      allowInsecureLocalhost &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export class OtlpHttpTransportAdapter implements TelemetryTransportPort {
  private readonly endpointUrl: string;
  private readonly host: string;
  private readonly headers: Readonly<Record<string, string>>;
  private readonly timeoutMs: number;
  private readonly pacing: HostPacingGuard;
  private readonly fetchImpl: FetchLike;

  public constructor(options: OtlpHttpAdapterOptions) {
    if (!isAllowedEndpoint(options.endpointUrl, options.allowInsecureLocalhost ?? false)) {
      throw new Error("OTLP endpoint must use https:// (or http://127.0.0.1 when explicitly allowed)");
    }
    this.endpointUrl = options.endpointUrl;
    this.host = new URL(options.endpointUrl).host;
    this.headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.headers ?? {})
    };
    this.timeoutMs = Math.max(100, options.timeoutMs ?? 5_000);
    this.pacing = new HostPacingGuard(options.pacingPolicy ?? DEFAULT_PACING, options.clock ?? new SystemClock());
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  }

  public async send(
    payload: OtlpExportPayload,
    context: ExecutionContext
  ): Promise<TelemetryDispatchResult> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return { ok: false, statusCode: context.signal?.aborted ? 499 : 400 };
    }

    const lease = this.pacing.acquire(this.host);
    if (!lease.ok) {
      return { ok: false, statusCode: 429 };
    }

    const ac = new AbortController();
    const onParentAbort = (): void => ac.abort();
    context.signal?.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), this.timeoutMs);

    try {
      const safeBody = canonicalJson(redactObject(payload));
      const res = await this.fetchImpl(this.endpointUrl, {
        method: "POST",
        headers: {
          ...this.headers,
          "X-Tenant-Id": context.tenantId,
          "X-Correlation-Id": context.correlationId
        },
        body: safeBody,
        signal: ac.signal
      });
      if (res.status === 429 || res.status === 503) {
        const retryHeader = res.headers?.get("retry-after");
        const parsedSec = retryHeader ? Number.parseInt(retryHeader, 10) : Number.NaN;
        const retryAfterMs = Number.isFinite(parsedSec) && parsedSec > 0 ? parsedSec * 1000 : undefined;
        this.pacing.reportBlockSignal(this.host, retryAfterMs);
        return retryAfterMs !== undefined
          ? { ok: false, statusCode: res.status, retryAfterMs }
          : { ok: false, statusCode: res.status };
      }
      return { ok: res.ok, statusCode: res.status };
    } catch {
      return { ok: false, statusCode: ac.signal.aborted ? 499 : 503 };
    } finally {
      clearTimeout(timer);
      context.signal?.removeEventListener("abort", onParentAbort);
      lease.value();
    }
  }
}
