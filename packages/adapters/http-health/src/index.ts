// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface HealthDependencyStatus {
  readonly name: string;
  readonly status: "ok" | "degraded" | "down";
  readonly latencyMs?: number;
}

export interface HealthHttpResponse {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HealthRouterOptions {
  readonly version: string;
  readonly environment: string;
  readonly startedAtMs?: number;
  readonly clock?: ClockProvider;
  readonly isAuthorized?: (headers: Readonly<Record<string, string | undefined>>) => boolean;
  readonly checkDependencies?: () => Promise<readonly HealthDependencyStatus[]>;
  readonly getTelemetry?: () => Readonly<Record<string, unknown>>;
}

const NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
  "X-Content-Type-Options": "nosniff"
};

export class StandardHealthRouter {
  private readonly clock: ClockProvider;
  private readonly startedAtMs: number;
  private readonly options: HealthRouterOptions;

  public constructor(options: HealthRouterOptions) {
    this.options = options;
    this.clock = options.clock ?? new SystemClock();
    this.startedAtMs = options.startedAtMs ?? this.clock.nowMs();
  }

  public async handle(
    pathname: string,
    headers: Readonly<Record<string, string | undefined>> = {}
  ): Promise<HealthHttpResponse> {
    const uptimeSec = Math.max(0, Math.floor((this.clock.nowMs() - this.startedAtMs) / 1000));

    if (pathname === "/api/v1/health") {
      const authorized = this.options.isAuthorized?.(headers) ?? false;
      if (!authorized) {
        return {
          statusCode: 200,
          headers: NO_STORE_HEADERS,
          body: canonicalJson({ ok: true, uptime_sec: uptimeSec })
        };
      }
      const deps = this.options.checkDependencies ? await this.options.checkDependencies() : [];
      const overall = deps.some((d) => d.status === "down")
        ? "down"
        : deps.some((d) => d.status === "degraded")
          ? "degraded"
          : "ok";
      return {
        statusCode: overall === "down" ? 503 : 200,
        headers: NO_STORE_HEADERS,
        body: canonicalJson({
          ok: overall !== "down",
          status: overall,
          version: this.options.version,
          environment: this.options.environment,
          uptime_sec: uptimeSec,
          timestamp: this.clock.nowIso(),
          dependencies: deps
        })
      };
    }

    if (pathname === "/api/v1/telemetry") {
      const authorized = this.options.isAuthorized?.(headers) ?? false;
      if (!authorized) {
        return {
          statusCode: 403,
          headers: NO_STORE_HEADERS,
          body: canonicalJson({ ok: false, error: { code: "FORBIDDEN", message: "Telemetry restricted" } })
        };
      }
      const data = redactObject(this.options.getTelemetry ? this.options.getTelemetry() : {});
      return {
        statusCode: 200,
        headers: NO_STORE_HEADERS,
        body: canonicalJson({ ok: true, uptime_sec: uptimeSec, timestamp: this.clock.nowIso(), data })
      };
    }

    return {
      statusCode: 404,
      headers: NO_STORE_HEADERS,
      body: canonicalJson({ ok: false, error: { code: "NOT_FOUND", message: "Route not found" } })
    };
  }
}
