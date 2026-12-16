// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export type SpanKind = "INTERNAL" | "SERVER" | "CLIENT" | "PRODUCER" | "CONSUMER";

export type SpanStatusCode = "UNSET" | "OK" | "ERROR";

export interface SpanStatus {
  readonly code: SpanStatusCode;
  readonly message?: string;
}

export interface SpanContext {
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: number;
  readonly traceState?: string;
  readonly isRemote?: boolean;
}

export interface SpanEvent {
  readonly name: string;
  readonly timestampMs: number;
  readonly hlcTimestamp?: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export interface SpanRecord {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly traceFlags: number;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly name: string;
  readonly kind: SpanKind;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly startHlc?: string;
  readonly endHlc?: string;
  readonly status: SpanStatus;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly events: readonly SpanEvent[];
}

export type LogSeverity = "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";

export interface StructuredLogRecord {
  readonly timestampMs: number;
  readonly hlcTimestamp?: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly traceId?: string;
  readonly spanId?: string;
  readonly severity: LogSeverity;
  readonly body: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export interface HistogramSummary {
  readonly count: number;
  readonly sum: number;
  readonly min: number;
  readonly max: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly p999: number;
}

export interface MetricSnapshotPoint {
  readonly name: string;
  readonly type: "COUNTER" | "GAUGE" | "HISTOGRAM";
  readonly unit: string;
  readonly timestampMs: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly value?: number;
  readonly histogram?: HistogramSummary;
}

export interface TelemetryBatch {
  readonly batchId: string;
  readonly tenantId: string;
  readonly generatedAtMs: number;
  readonly resourceAttributes: Readonly<Record<string, string>>;
  readonly spans: readonly SpanRecord[];
  readonly metrics: readonly MetricSnapshotPoint[];
  readonly logs: readonly StructuredLogRecord[];
}

export interface AuditRecordSink {
  emitAuditRecord(record: {
    readonly tenantId: string;
    readonly correlationId: string;
    readonly traceId?: string;
    readonly spanId?: string;
    readonly action: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }): Promise<void> | void;
}
