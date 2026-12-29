// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { HlcStamp } from "@lexsank/core-time";

export type { HlcStamp } from "@lexsank/core-time";

export type ObservabilityErrorCode =
  | "INVALID_TRACEPARENT"
  | "INVALID_TRACESTATE"
  | "INVALID_HLC_STAMP"
  | "CONTEXT_ABORTED"
  | "INVALID_CONTEXT"
  | "SPAN_ALREADY_ENDED"
  | "CARDINALITY_LIMIT_EXCEEDED"
  | "QUEUE_FULL"
  | "EXPORTER_FAILURE"
  | "INVALID_ARGUMENT";

export interface ObservabilityError {
  readonly code: ObservabilityErrorCode;
  readonly message: string;
  readonly cause?: unknown;
}

export interface W3CTraceContext {
  readonly version: "00";
  readonly traceId: string;
  readonly parentId: string;
  readonly traceFlags: number;
  readonly traceState?: ReadonlyMap<string, string>;
}

export interface CausalContext {
  readonly trace: W3CTraceContext;
  readonly hlc: HlcStamp;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly causationId?: string;
}

export type SpanStatusCode = "UNSET" | "OK" | "ERROR";
export type SpanLifecycleState = "ACTIVE" | "ENDED" | "CANCELLED";

export interface SpanRecord {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly tenantId: string;
  readonly name: string;
  readonly startHlc: HlcStamp;
  readonly endHlc?: HlcStamp;
  readonly startWallMs: number;
  readonly endWallMs?: number;
  readonly status: SpanStatusCode;
  readonly state: SpanLifecycleState;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export type MetricKind = "COUNTER" | "GAUGE" | "HISTOGRAM";

export interface CausalMetricSample {
  readonly kind: MetricKind;
  readonly name: string;
  readonly tenantId: string;
  readonly value: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly hlc: HlcStamp;
  readonly traceId?: string;
  readonly spanId?: string;
}

export interface HistogramSnapshot {
  readonly count: number;
  readonly sum: number;
  readonly min: number;
  readonly max: number;
  readonly buckets: Readonly<Record<string, number>>;
}

export type SamplingDecision = "DROP" | "RECORD_ONLY" | "RECORD_AND_SAMPLE";

export interface SamplerInput {
  readonly tenantId: string;
  readonly name: string;
  readonly parentTraceFlags?: number;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export interface TraceIdGeneratorPort {
  nextTraceId(): string;
  nextSpanId(): string;
}

export interface SamplerPort {
  shouldSample(input: SamplerInput): SamplingDecision;
}

export interface ContextPropagatorPort {
  extract(headers: Readonly<Record<string, string | undefined>>): Result<W3CTraceContext, ObservabilityError>;
  inject(ctx: W3CTraceContext, headers: Record<string, string>): void;
}

export interface SpanExporterPort {
  exportSpans(
    ctx: ExecutionContext,
    spans: readonly SpanRecord[]
  ): Promise<Result<void, ObservabilityError>>;
}

export interface MetricsSinkPort {
  flushMetrics(
    ctx: ExecutionContext,
    samples: readonly CausalMetricSample[]
  ): Promise<Result<void, ObservabilityError>>;
}

export interface EventSinkPort {
  emit(
    ctx: ExecutionContext,
    event: Readonly<Record<string, unknown>>
  ): Promise<Result<void, ObservabilityError>>;
}

export function compareHlcStamps(a: HlcStamp, b: HlcStamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs < b.physicalMs ? -1 : 1;
  if (a.logical !== b.logical) return a.logical < b.logical ? -1 : 1;
  if (a.nodeId === b.nodeId) return 0;
  return a.nodeId < b.nodeId ? -1 : 1;
}
