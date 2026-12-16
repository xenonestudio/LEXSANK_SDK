// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import type { ClockProvider } from "@lexsank/core-time";
import type { MetricSnapshotPoint } from "./contracts.js";
import { HdrHistogram } from "./hdr-histogram.js";

export interface MetricDefinition {
  readonly name: string;
  readonly type: "COUNTER" | "GAUGE" | "HISTOGRAM";
  readonly unit: string;
  readonly allowedLabelKeys?: readonly string[];
  readonly maxSeriesPerMetric?: number;
  readonly maxHistogramValue?: number;
}

interface MetricBucket {
  readonly def: MetricDefinition;
  readonly allowedSet: ReadonlySet<string> | undefined;
  readonly maxSeries: number;
  readonly series: Map<string, { labels: Record<string, string>; value: number; histogram?: HdrHistogram }>;
}

const OVERFLOW_KEY = "__overflow__";

export class MetricsCollector {
  private readonly metrics = new Map<string, MetricBucket>();

  public defineMetric(def: MetricDefinition): void {
    if (this.metrics.has(def.name)) return;
    this.metrics.set(def.name, {
      def,
      allowedSet: def.allowedLabelKeys ? new Set(def.allowedLabelKeys) : undefined,
      maxSeries: Math.max(1, def.maxSeriesPerMetric ?? 256),
      series: new Map()
    });
  }

  private resolveSeries(
    bucket: MetricBucket,
    rawLabels: Readonly<Record<string, string>>
  ): { labels: Record<string, string>; value: number; histogram?: HdrHistogram } {
    const filtered: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawLabels)) {
      if (bucket.allowedSet && !bucket.allowedSet.has(k)) continue;
      filtered[k] = v;
    }

    const key = canonicalJson(filtered);
    const existing = bucket.series.get(key);
    if (existing) return existing;

    if (bucket.series.size >= bucket.maxSeries) {
      let overflow = bucket.series.get(OVERFLOW_KEY);
      if (!overflow) {
        overflow = {
          labels: { overflow: "true" },
          value: 0,
          ...(bucket.def.type === "HISTOGRAM"
            ? { histogram: new HdrHistogram(bucket.def.maxHistogramValue) }
            : {})
        };
        bucket.series.set(OVERFLOW_KEY, overflow);
      }
      return overflow;
    }

    const created = {
      labels: filtered,
      value: 0,
      ...(bucket.def.type === "HISTOGRAM"
        ? { histogram: new HdrHistogram(bucket.def.maxHistogramValue) }
        : {})
    };
    bucket.series.set(key, created);
    return created;
  }

  public addCounter(name: string, delta: number, labels: Readonly<Record<string, string>> = {}): void {
    const bucket = this.metrics.get(name);
    if (!bucket || bucket.def.type !== "COUNTER" || !Number.isFinite(delta) || delta < 0) return;
    const entry = this.resolveSeries(bucket, labels);
    entry.value += delta;
  }

  public setGauge(name: string, value: number, labels: Readonly<Record<string, string>> = {}): void {
    const bucket = this.metrics.get(name);
    if (!bucket || bucket.def.type !== "GAUGE" || !Number.isFinite(value)) return;
    const entry = this.resolveSeries(bucket, labels);
    entry.value = value;
  }

  public recordHistogram(name: string, value: number, labels: Readonly<Record<string, string>> = {}): void {
    const bucket = this.metrics.get(name);
    if (!bucket || bucket.def.type !== "HISTOGRAM") return;
    const entry = this.resolveSeries(bucket, labels);
    entry.histogram?.record(value);
  }

  public collectSnapshot(clock: ClockProvider, resetHistograms = false): readonly MetricSnapshotPoint[] {
    const ts = clock.nowMs();
    const out: MetricSnapshotPoint[] = [];

    for (const bucket of this.metrics.values()) {
      for (const entry of bucket.series.values()) {
        if (bucket.def.type === "HISTOGRAM" && entry.histogram) {
          out.push({
            name: bucket.def.name,
            type: "HISTOGRAM",
            unit: bucket.def.unit,
            timestampMs: ts,
            labels: { ...entry.labels },
            histogram: entry.histogram.snapshot()
          });
          if (resetHistograms) entry.histogram.reset();
        } else {
          out.push({
            name: bucket.def.name,
            type: bucket.def.type,
            unit: bucket.def.unit,
            timestampMs: ts,
            labels: { ...entry.labels },
            value: entry.value
          });
        }
      }
    }

    return out;
  }
}
