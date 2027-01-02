// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { redactObject } from "@lexsank/core-canonical";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import {
  TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION,
  type HealthStatus,
  type TelemetryAttributes,
  type TelemetryError
} from "./index.js";

export interface DiagnosticSpan {
  readonly schemaVersion: typeof TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION;
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startMs: number;
  readonly endMs?: number;
  readonly durationMs?: number;
  readonly hlcTimestamp: string;
  readonly status: "ok" | "error" | "cancelled";
  readonly attributes: TelemetryAttributes;
}

export interface AnomalyRecord {
  readonly componentId: string;
  readonly metricName: string;
  readonly severity: "warn" | "error" | "critical";
  readonly observedFixed: number;
  readonly expectedFixed: number;
  readonly detectedAtMs: number;
  readonly reason: string;
}

export interface ComponentHealthProbeResult {
  readonly componentId: string;
  readonly status: HealthStatus;
  readonly scoreFixed: number;
  readonly checkedAtMs: number;
}

export interface HealthProbePort {
  probe(componentId: string, ctx: ExecutionContext): Promise<Result<ComponentHealthProbeResult, TelemetryError>>;
}

export interface TelemetrySinkPort {
  exportSpans(spans: readonly DiagnosticSpan[], ctx: ExecutionContext): Promise<Result<number, TelemetryError>>;
}

export class DiagnosticSpanTracer {
  private readonly active = new Map<string, DiagnosticSpan>();
  private readonly completed: DiagnosticSpan[] = [];
  private nextSpanSeq = 1;

  public constructor(
    private readonly hlc: BoundedHlcClock,
    private readonly clock: ClockProvider,
    private readonly maxActiveSpans = 1_024
  ) {}

  public startSpan(
    traceId: string,
    name: string,
    parentSpanId?: string,
    attributes?: TelemetryAttributes
  ): Result<DiagnosticSpan, TelemetryError> {
    if (this.active.size >= this.maxActiveSpans) {
      return err({ code: "TELEMETRY_INVALID_CONFIG", message: "Maximum active diagnostic spans exceeded" });
    }
    const spanId = `span-${this.nextSpanSeq++}`;
    const safeAttrs = attributes !== undefined ? (redactObject(attributes) as TelemetryAttributes) : {};
    const span: DiagnosticSpan = {
      schemaVersion: TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION,
      traceId,
      spanId,
      ...(parentSpanId !== undefined ? { parentSpanId } : {}),
      name,
      startMs: this.clock.nowMs(),
      hlcTimestamp: formatHlcStamp(this.hlc.now()),
      status: "ok",
      attributes: safeAttrs
    };
    this.active.set(spanId, span);
    return ok(span);
  }

  public endSpan(spanId: string, status: "ok" | "error" | "cancelled" = "ok"): Result<DiagnosticSpan, TelemetryError> {
    const existing = this.active.get(spanId);
    if (!existing) {
      return err({ code: "TELEMETRY_INVALID_CONFIG", message: `Span ${spanId} not found` });
    }
    this.active.delete(spanId);
    const endMs = this.clock.nowMs();
    const finished: DiagnosticSpan = {
      ...existing,
      endMs,
      durationMs: Math.max(0, endMs - existing.startMs),
      status
    };
    this.completed.push(finished);
    return ok(finished);
  }

  public drainCompleted(): readonly DiagnosticSpan[] {
    const out = this.completed.slice();
    this.completed.length = 0;
    return out;
  }
}

export function detectThresholdAnomaly(params: {
  readonly componentId: string;
  readonly metricName: string;
  readonly observedFixed: number;
  readonly expectedFixed: number;
  readonly warnDeltaFixed: number;
  readonly criticalDeltaFixed: number;
  readonly detectedAtMs: number;
}): AnomalyRecord | null {
  const delta = Math.abs(params.observedFixed - params.expectedFixed);
  if (delta >= params.criticalDeltaFixed) {
    return {
      componentId: params.componentId,
      metricName: params.metricName,
      severity: "critical",
      observedFixed: params.observedFixed,
      expectedFixed: params.expectedFixed,
      detectedAtMs: params.detectedAtMs,
      reason: `Delta ${delta} >= critical threshold ${params.criticalDeltaFixed}`
    };
  }
  if (delta >= params.warnDeltaFixed) {
    return {
      componentId: params.componentId,
      metricName: params.metricName,
      severity: "warn",
      observedFixed: params.observedFixed,
      expectedFixed: params.expectedFixed,
      detectedAtMs: params.detectedAtMs,
      reason: `Delta ${delta} >= warning threshold ${params.warnDeltaFixed}`
    };
  }
  return null;
}
