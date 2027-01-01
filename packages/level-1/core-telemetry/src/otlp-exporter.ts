// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, KernelError, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { abortableSleep } from "@lexsank/core-resilience";
import { defaultIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import type {
  LogSeverity,
  MetricSnapshotPoint,
  SpanKind,
  SpanRecord,
  StructuredLogRecord,
  TelemetryBatch
} from "./contracts.js";

const SPAN_KIND_TO_OTLP: Record<SpanKind, number> = {
  INTERNAL: 1,
  SERVER: 2,
  CLIENT: 3,
  PRODUCER: 4,
  CONSUMER: 5
};

const SEVERITY_TO_OTLP: Record<LogSeverity, number> = {
  TRACE: 1,
  DEBUG: 5,
  INFO: 9,
  WARN: 13,
  ERROR: 17,
  FATAL: 21
};

export interface OtlpExportPayload {
  readonly resourceSpans: readonly Record<string, unknown>[];
  readonly resourceMetrics: readonly Record<string, unknown>[];
  readonly resourceLogs: readonly Record<string, unknown>[];
}

export function serializeToOtlp(batch: TelemetryBatch): OtlpExportPayload {
  const safeBatch = redactObject(batch);
  const resourceAttrs = Object.entries(safeBatch.resourceAttributes).map(([key, value]) => ({
    key,
    value: { stringValue: String(value) }
  }));

  const resourceSpans =
    safeBatch.spans.length === 0
      ? []
      : [
          {
            resource: { attributes: resourceAttrs },
            scopeSpans: [
              {
                scope: { name: "@lexsank/core-telemetry", version: "0.2.0" },
                spans: safeBatch.spans.map((s) => ({
                  traceId: s.traceId,
                  spanId: s.spanId,
                  ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                  name: s.name,
                  kind: SPAN_KIND_TO_OTLP[s.kind],
                  startTimeUnixNano: (BigInt(Math.floor(s.startTimeMs)) * 1_000_000n).toString(),
                  endTimeUnixNano: (BigInt(Math.floor(s.endTimeMs)) * 1_000_000n).toString(),
                  status: { code: s.status.code === "OK" ? 1 : s.status.code === "ERROR" ? 2 : 0, ...(s.status.message ? { message: s.status.message } : {}) },
                  attributes: {
                    ...s.attributes,
                    "lexsank.tenant_id": s.tenantId,
                    "lexsank.correlation_id": s.correlationId,
                    ...(s.startHlc ? { "lexsank.hlc.start": s.startHlc } : {}),
                    ...(s.endHlc ? { "lexsank.hlc.end": s.endHlc } : {})
                  },
                  events: s.events
                }))
              }
            ]
          }
        ];

  const resourceMetrics =
    safeBatch.metrics.length === 0
      ? []
      : [
          {
            resource: { attributes: resourceAttrs },
            scopeMetrics: [
              {
                scope: { name: "@lexsank/core-telemetry", version: "0.2.0" },
                metrics: safeBatch.metrics.map((m) => ({
                  name: m.name,
                  unit: m.unit,
                  type: m.type,
                  timeUnixNano: (BigInt(Math.floor(m.timestampMs)) * 1_000_000n).toString(),
                  labels: m.labels,
                  ...(m.value !== undefined ? { value: m.value } : {}),
                  ...(m.histogram
                    ? {
                        summary: {
                          count: m.histogram.count,
                          sum: m.histogram.sum,
                          min: m.histogram.min,
                          max: m.histogram.max,
                          quantiles: [
                            { quantile: 0.5, value: m.histogram.p50 },
                            { quantile: 0.95, value: m.histogram.p95 },
                            { quantile: 0.99, value: m.histogram.p99 },
                            { quantile: 0.999, value: m.histogram.p999 }
                          ]
                        }
                      }
                    : {})
                }))
              }
            ]
          }
        ];

  const resourceLogs =
    safeBatch.logs.length === 0
      ? []
      : [
          {
            resource: { attributes: resourceAttrs },
            scopeLogs: [
              {
                scope: { name: "@lexsank/core-telemetry", version: "0.2.0" },
                logRecords: safeBatch.logs.map((l) => ({
                  timeUnixNano: (BigInt(Math.floor(l.timestampMs)) * 1_000_000n).toString(),
                  severityNumber: SEVERITY_TO_OTLP[l.severity],
                  severityText: l.severity,
                  body: { stringValue: l.body },
                  ...(l.traceId ? { traceId: l.traceId } : {}),
                  ...(l.spanId ? { spanId: l.spanId } : {}),
                  attributes: {
                    ...l.attributes,
                    "lexsank.tenant_id": l.tenantId,
                    "lexsank.correlation_id": l.correlationId
                  }
                }))
              }
            ]
          }
        ];

  return { resourceSpans, resourceMetrics, resourceLogs };
}

export interface TelemetryDispatchResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly retryAfterMs?: number;
}

export interface TelemetryTransportPort {
  send(payload: OtlpExportPayload, context: ExecutionContext): Promise<TelemetryDispatchResult>;
}

export interface OtlpExporterOptions {
  readonly tenantId: string;
  readonly resourceAttributes?: Readonly<Record<string, string>>;
  readonly maxBatchSize?: number;
  readonly maxQueueSize?: number;
  readonly maxQueueBytes?: number;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
  readonly randomFn?: () => number;
}

export class OtlpBatchExporter {
  private readonly tenantId: string;
  private readonly resourceAttributes: Readonly<Record<string, string>>;
  private readonly maxBatchSize: number;
  private readonly maxQueueSize: number;
  private readonly maxQueueBytes: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly randomFn: () => number;

  private readonly spanQueue: SpanRecord[] = [];
  private readonly metricQueue: MetricSnapshotPoint[] = [];
  private readonly logQueue: StructuredLogRecord[] = [];
  private logHead = 0;
  private queuedLogBytes = 0;
  private droppedBatches = 0;

  public constructor(
    private readonly transport: TelemetryTransportPort,
    options: OtlpExporterOptions
  ) {
    this.tenantId = options.tenantId;
    this.resourceAttributes = options.resourceAttributes ?? {};
    this.maxBatchSize = Math.max(1, options.maxBatchSize ?? 256);
    this.maxQueueSize = Math.max(this.maxBatchSize, options.maxQueueSize ?? 1024);
    this.maxQueueBytes = Math.max(4096, options.maxQueueBytes ?? 4_194_304);
    this.maxRetries = Math.max(0, options.maxRetries ?? 3);
    this.baseBackoffMs = Math.max(10, options.baseBackoffMs ?? 100);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 10_000);
    this.clock = options.clock ?? new SystemClock();
    this.idGenerator = options.idGenerator ?? defaultIdGenerator;
    this.randomFn = options.randomFn ?? Math.random;
  }

  public get droppedBatchesCount(): number {
    return this.droppedBatches;
  }

  public enqueueSpan(span: SpanRecord): void {
    if (this.spanQueue.length >= this.maxQueueSize) {
      // Drop unsampled spans first, otherwise drop oldest
      const unsampledIdx = this.spanQueue.findIndex((s) => (s.traceFlags & 0x01) === 0);
      if (unsampledIdx >= 0) this.spanQueue.splice(unsampledIdx, 1);
      else this.spanQueue.shift();
    }
    this.spanQueue.push(span);
  }

  public enqueueMetric(metric: MetricSnapshotPoint): void {
    if (this.metricQueue.length >= this.maxQueueSize) this.metricQueue.shift();
    this.metricQueue.push(metric);
  }

  public enqueueLog(log: StructuredLogRecord): void {
    const estBytes = log.body.length + 128;
    while (
      (this.currentLogQueueLength >= this.maxQueueSize || this.queuedLogBytes + estBytes > this.maxQueueBytes) &&
      this.currentLogQueueLength > 0
    ) {
      const evicted = this.logQueue[this.logHead++];
      if (evicted) this.queuedLogBytes = Math.max(0, this.queuedLogBytes - (evicted.body.length + 128));
    }
    if (this.logHead >= 64 && this.logHead * 2 >= this.logQueue.length) {
      this.logQueue.splice(0, this.logHead);
      this.logHead = 0;
    }
    this.logQueue.push(log);
    this.queuedLogBytes += estBytes;
  }

  public get currentLogQueueLength(): number {
    return this.logQueue.length - this.logHead;
  }

  public async forceFlush(context: ExecutionContext): Promise<Result<number, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    let exportedBatches = 0;
    while (this.spanQueue.length > 0 || this.metricQueue.length > 0 || this.currentLogQueueLength > 0) {
      const takeLogs = Math.min(this.maxBatchSize, this.currentLogQueueLength);
      const drainedLogs = this.logQueue.slice(this.logHead, this.logHead + takeLogs);
      this.logHead += takeLogs;
      if (this.logHead >= this.logQueue.length) {
        this.logQueue.length = 0;
        this.logHead = 0;
      }
      for (const l of drainedLogs) {
        this.queuedLogBytes = Math.max(0, this.queuedLogBytes - (l.body.length + 128));
      }
      const batch: TelemetryBatch = {
        batchId: this.idGenerator.nextId("otlp"),
        tenantId: this.tenantId,
        generatedAtMs: this.clock.nowMs(),
        resourceAttributes: this.resourceAttributes,
        spans: this.spanQueue.splice(0, this.maxBatchSize),
        metrics: this.metricQueue.splice(0, this.maxBatchSize),
        logs: drainedLogs
      };

      const payload = serializeToOtlp(batch);
      const sent = await this.dispatchWithBackoff(payload, context);
      if (!sent.ok) return sent;
      if (sent.value) exportedBatches += 1;
    }

    return ok(exportedBatches);
  }

  private async dispatchWithBackoff(
    payload: OtlpExportPayload,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      if (context.signal?.aborted) {
        return err(new KernelError({ code: "EXPORT_ABORTED", message: "OTLP export aborted", statusCode: 499 }));
      }
      const res = await this.transport.send(payload, context);
      if (res.ok) return ok(true);

      // Permanent client errors -> drop immediately without retry
      if (res.statusCode === 400 || res.statusCode === 401 || res.statusCode === 403) {
        this.droppedBatches += 1;
        return ok(false);
      }

      if (attempt <= this.maxRetries) {
        const cap = Math.min(this.maxBackoffMs, this.baseBackoffMs * Math.pow(2, attempt - 1));
        const delayMs = res.retryAfterMs !== undefined ? res.retryAfterMs : Math.floor(this.randomFn() * cap);
        const slept = await abortableSleep(delayMs, context.signal);
        if (!slept.ok) return err(slept.error);
      }
    }

    this.droppedBatches += 1;
    return ok(false);
  }

  public async shutdown(context: ExecutionContext): Promise<Result<number, KernelError>> {
    return this.forceFlush(context);
  }
}
