// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, SystemClock, type ClockProvider } from "@lexsank/core-time";
import type {
  CausalMetricSample,
  HistogramSnapshot,
  MetricsSinkPort,
  ObservabilityError
} from "./types.js";

export type CardinalityPolicy = "DROP_NEW" | "EVICT_OLDEST";

export interface CausalMetricsOptions {
  readonly nodeId: string;
  readonly clock?: ClockProvider;
  readonly maxSeries?: number;
  readonly cardinalityPolicy?: CardinalityPolicy;
  readonly defaultHistogramBuckets?: readonly number[];
  readonly maxSampleBuffer?: number;
}

export interface MetricRecordOptions {
  readonly labels?: Readonly<Record<string, string>>;
  readonly traceId?: string;
  readonly spanId?: string;
}

interface HistogramState {
  count: number;
  sum: number;
  min: number;
  max: number;
  readonly boundaries: readonly number[];
  readonly counts: number[];
}

export class CausalMetricsEngine {
  private readonly clock: ClockProvider;
  private readonly hlcClock: BoundedHlcClock;
  private readonly maxSeries: number;
  private readonly cardinalityPolicy: CardinalityPolicy;
  private readonly defaultBuckets: readonly number[];
  private readonly maxSampleBuffer: number;

  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();
  private readonly histograms = new Map<string, HistogramState>();
  private readonly seriesOrder: string[] = [];
  private readonly activeSeries = new Set<string>();
  private readonly samples: CausalMetricSample[] = [];
  private droppedSamples = 0;

  public constructor(options: CausalMetricsOptions) {
    this.clock = options.clock ?? new SystemClock();
    this.hlcClock = new BoundedHlcClock(options.nodeId, this.clock);
    this.maxSeries = Math.max(1, options.maxSeries ?? 2048);
    this.cardinalityPolicy = options.cardinalityPolicy ?? "DROP_NEW";
    this.defaultBuckets = options.defaultHistogramBuckets ?? [5, 10, 25, 50, 100, 250, 500, 1000];
    this.maxSampleBuffer = Math.max(1, options.maxSampleBuffer ?? 4096);
  }

  public get seriesCount(): number {
    return this.activeSeries.size;
  }

  public get droppedCount(): number {
    return this.droppedSamples;
  }

  private sanitizeLabels(labels?: Readonly<Record<string, string>>): Record<string, string> {
    if (!labels) return {};
    const redacted = redactObject(labels);
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(redacted)) {
      out[k] = typeof v === "string" ? v : String(v);
    }
    return out;
  }

  private buildSeriesKey(
    kind: string,
    tenantId: string,
    name: string,
    labels: Readonly<Record<string, string>>
  ): string {
    return canonicalJson({ kind, labels, name, tenantId });
  }

  private ensureSeries(key: string): Result<void, ObservabilityError> {
    if (this.activeSeries.has(key)) return ok(undefined);
    if (this.activeSeries.size >= this.maxSeries) {
      if (this.cardinalityPolicy === "DROP_NEW") {
        this.droppedSamples += 1;
        return err({
          code: "CARDINALITY_LIMIT_EXCEEDED",
          message: `Metric series limit (${this.maxSeries}) exceeded`
        });
      }
      const oldest = this.seriesOrder.shift();
      if (oldest !== undefined) {
        this.activeSeries.delete(oldest);
        this.counters.delete(oldest);
        this.gauges.delete(oldest);
        this.histograms.delete(oldest);
      }
    }
    this.activeSeries.add(key);
    this.seriesOrder.push(key);
    return ok(undefined);
  }

  private recordSample(sample: CausalMetricSample): void {
    if (this.samples.length >= this.maxSampleBuffer) {
      this.droppedSamples += 1;
      return;
    }
    this.samples.push(sample);
  }

  public incrementCounter(
    tenantId: string,
    name: string,
    delta = 1,
    options?: MetricRecordOptions
  ): Result<number, ObservabilityError> {
    if (!tenantId.trim() || !name.trim() || !Number.isFinite(delta) || delta < 0) {
      return err({ code: "INVALID_ARGUMENT", message: "Counter requires tenantId, name, and non-negative finite delta" });
    }
    const labels = this.sanitizeLabels(options?.labels);
    const key = this.buildSeriesKey("COUNTER", tenantId, name, labels);
    const slot = this.ensureSeries(key);
    if (!slot.ok) return slot;

    const next = (this.counters.get(key) ?? 0) + delta;
    this.counters.set(key, next);
    this.recordSample({
      kind: "COUNTER",
      name,
      tenantId,
      value: next,
      labels,
      hlc: this.hlcClock.now(),
      ...(options?.traceId !== undefined ? { traceId: options.traceId } : {}),
      ...(options?.spanId !== undefined ? { spanId: options.spanId } : {})
    });
    return ok(next);
  }

  public setGauge(
    tenantId: string,
    name: string,
    value: number,
    options?: MetricRecordOptions
  ): Result<number, ObservabilityError> {
    if (!tenantId.trim() || !name.trim() || !Number.isFinite(value)) {
      return err({ code: "INVALID_ARGUMENT", message: "Gauge requires tenantId, name, and finite value" });
    }
    const labels = this.sanitizeLabels(options?.labels);
    const key = this.buildSeriesKey("GAUGE", tenantId, name, labels);
    const slot = this.ensureSeries(key);
    if (!slot.ok) return slot;

    this.gauges.set(key, value);
    this.recordSample({
      kind: "GAUGE",
      name,
      tenantId,
      value,
      labels,
      hlc: this.hlcClock.now(),
      ...(options?.traceId !== undefined ? { traceId: options.traceId } : {}),
      ...(options?.spanId !== undefined ? { spanId: options.spanId } : {})
    });
    return ok(value);
  }

  public observeHistogram(
    tenantId: string,
    name: string,
    value: number,
    options?: MetricRecordOptions & { readonly buckets?: readonly number[] }
  ): Result<HistogramSnapshot, ObservabilityError> {
    if (!tenantId.trim() || !name.trim() || !Number.isFinite(value)) {
      return err({ code: "INVALID_ARGUMENT", message: "Histogram requires tenantId, name, and finite value" });
    }
    const labels = this.sanitizeLabels(options?.labels);
    const key = this.buildSeriesKey("HISTOGRAM", tenantId, name, labels);
    const slot = this.ensureSeries(key);
    if (!slot.ok) return slot;

    let h = this.histograms.get(key);
    if (!h) {
      const boundaries = [...(options?.buckets ?? this.defaultBuckets)].sort((a, b) => a - b);
      h = {
        count: 0,
        sum: 0,
        min: value,
        max: value,
        boundaries,
        counts: new Array<number>(boundaries.length + 1).fill(0)
      };
      this.histograms.set(key, h);
    }

    h.count += 1;
    h.sum += value;
    if (value < h.min) h.min = value;
    if (value > h.max) h.max = value;

    let placed = false;
    for (let i = 0; i < h.boundaries.length; i++) {
      const bound = h.boundaries[i];
      if (bound !== undefined && value <= bound) {
        h.counts[i] = (h.counts[i] ?? 0) + 1;
        placed = true;
        break;
      }
    }
    if (!placed) {
      const infIdx = h.boundaries.length;
      h.counts[infIdx] = (h.counts[infIdx] ?? 0) + 1;
    }

    this.recordSample({
      kind: "HISTOGRAM",
      name,
      tenantId,
      value,
      labels,
      hlc: this.hlcClock.now(),
      ...(options?.traceId !== undefined ? { traceId: options.traceId } : {}),
      ...(options?.spanId !== undefined ? { spanId: options.spanId } : {})
    });

    const buckets: Record<string, number> = {};
    for (let i = 0; i < h.boundaries.length; i++) {
      buckets[String(h.boundaries[i])] = h.counts[i] ?? 0;
    }
    buckets["+Inf"] = h.counts[h.boundaries.length] ?? 0;

    return ok({
      count: h.count,
      sum: h.sum,
      min: h.min,
      max: h.max,
      buckets
    });
  }

  public async flush(
    ctx: ExecutionContext,
    sink: MetricsSinkPort
  ): Promise<Result<number, ObservabilityError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err({
        code: ctx.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
        message: active.error.message
      });
    }
    if (this.samples.length === 0) return ok(0);
    const batch = this.samples.splice(0, this.samples.length);
    const res = await sink.flushMetrics(ctx, batch);
    if (!res.ok) return res;
    return ok(batch.length);
  }
}

export class InMemoryMetricsSink implements MetricsSinkPort {
  public readonly flushed: CausalMetricSample[] = [];

  public async flushMetrics(
    ctx: ExecutionContext,
    samples: readonly CausalMetricSample[]
  ): Promise<Result<void, ObservabilityError>> {
    if (ctx.signal?.aborted) {
      return err({ code: "CONTEXT_ABORTED", message: "Metric flush aborted by signal" });
    }
    for (const s of samples) this.flushed.push(s);
    return ok(undefined);
  }
}
