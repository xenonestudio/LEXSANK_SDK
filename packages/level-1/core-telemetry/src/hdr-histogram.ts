// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { HistogramSummary } from "./contracts.js";

const SUB_BUCKET_BITS = 7; // 2^7 = 128 sub-buckets per octave (< 0.78% error)
const SUB_BUCKET_COUNT = 1 << SUB_BUCKET_BITS;
const SUB_BUCKET_MASK = SUB_BUCKET_COUNT - 1;

export class HdrHistogram {
  public readonly maxTrackableValue: number;
  private readonly counts: Uint32Array;
  private totalCount = 0;
  private sum = 0;
  private minVal = Number.POSITIVE_INFINITY;
  private maxVal = 0;

  public constructor(maxTrackableValue = 65_536_000) {
    this.maxTrackableValue = Math.max(SUB_BUCKET_COUNT, Math.min(0x7fffffff, Math.floor(maxTrackableValue)));
    const maxIdx = this.valueToBucketIndex(this.maxTrackableValue);
    this.counts = new Uint32Array(maxIdx + 1);
  }

  private valueToBucketIndex(rawValue: number): number {
    const v = rawValue <= 0 ? 0 : rawValue >= this.maxTrackableValue ? this.maxTrackableValue : Math.floor(rawValue);
    if (v < SUB_BUCKET_COUNT) return v;
    const msb = 31 - Math.clz32(v);
    const shift = msb - SUB_BUCKET_BITS;
    const group = shift + 1;
    const sub = (v >>> shift) & SUB_BUCKET_MASK;
    return (group << SUB_BUCKET_BITS) + sub;
  }

  private bucketIndexToValue(index: number): number {
    if (index < SUB_BUCKET_COUNT) return index;
    const group = index >>> SUB_BUCKET_BITS;
    const sub = index & SUB_BUCKET_MASK;
    const shift = group - 1;
    return ((SUB_BUCKET_COUNT + sub) << shift) >>> 0;
  }

  public record(value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    const clamped = value > this.maxTrackableValue ? this.maxTrackableValue : value;
    const idx = this.valueToBucketIndex(clamped);
    this.counts[idx] = (this.counts[idx]! + 1) >>> 0;
    this.totalCount += 1;
    this.sum += clamped;
    if (clamped < this.minVal) this.minVal = clamped;
    if (clamped > this.maxVal) this.maxVal = clamped;
  }

  public percentile(p: number): number {
    if (this.totalCount === 0) return 0;
    const clampedP = Math.max(0, Math.min(100, p));
    const targetRank = Math.max(1, Math.ceil((clampedP / 100) * this.totalCount));
    let running = 0;
    for (let i = 0; i < this.counts.length; i++) {
      const c = this.counts[i]!;
      if (c === 0) continue;
      running += c;
      if (running >= targetRank) {
        return this.bucketIndexToValue(i);
      }
    }
    return this.maxVal;
  }

  public snapshot(): HistogramSummary {
    if (this.totalCount === 0) {
      return { count: 0, sum: 0, min: 0, max: 0, p50: 0, p95: 0, p99: 0, p999: 0 };
    }
    return {
      count: this.totalCount,
      sum: this.sum,
      min: this.minVal,
      max: this.maxVal,
      p50: this.percentile(50),
      p95: this.percentile(95),
      p99: this.percentile(99),
      p999: this.percentile(99.9)
    };
  }

  public reset(): void {
    this.counts.fill(0);
    this.totalCount = 0;
    this.sum = 0;
    this.minVal = Number.POSITIVE_INFINITY;
    this.maxVal = 0;
  }
}
