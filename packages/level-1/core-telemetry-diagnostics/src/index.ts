// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson, redactObject, scanAndRedactString } from "@lexsank/core-canonical";
import { digestHex, zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";

export const TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;

export type HealthStatus = "healthy" | "degraded" | "unhealthy" | "unknown";
export type TelemetryAttributes = Readonly<Record<string, string | number | boolean>>;

export interface TelemetryError {
  readonly code: "TELEMETRY_INVALID_CONFIG" | "TELEMETRY_ABORTED";
  readonly message: string;
}

export interface SloThreshold {
  readonly metricName: string;
  readonly targetFixed: number;
  readonly warningFixed: number;
  readonly comparator: "gte" | "lte";
}

export interface RealTimeDiagnosticReport {
  readonly schemaVersion: typeof TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION;
  readonly reportId: string;
  readonly generatedAtMs: number;
  readonly hlcTimestamp: string;
  readonly overallStatus: HealthStatus;
  readonly overallScoreFixed: number;
  readonly droppedSignals: number;
  readonly details: readonly string[];
  readonly digestHex: string;
}

export function evaluateSlo(threshold: SloThreshold, observedFixed: number): HealthStatus {
  if (threshold.comparator === "gte") {
    if (observedFixed >= threshold.targetFixed) return "healthy";
    if (observedFixed >= threshold.warningFixed) return "degraded";
    return "unhealthy";
  }
  if (observedFixed <= threshold.targetFixed) return "healthy";
  if (observedFixed <= threshold.warningFixed) return "degraded";
  return "unhealthy";
}

export class FixedPointRingBuffer {
  private readonly buf: Int32Array;
  private head = 0;
  private count = 0;

  constructor(private readonly capacity: number) {
    this.buf = new Int32Array(Math.max(1, capacity));
  }

  push(valueFixed: number): void {
    this.buf[this.head] = Math.trunc(valueFixed);
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  size(): number {
    return this.count;
  }

  p95Fixed(): number {
    if (this.count === 0) return 0;
    const copy = Array.from(this.buf.subarray(0, this.count));
    copy.sort((a, b) => a - b);
    const idx = Math.min(copy.length - 1, Math.floor(copy.length * 0.95));
    return copy[idx] ?? 0;
  }

  dispose(): void {
    zeroize(new Uint8Array(this.buf.buffer));
    this.head = 0;
    this.count = 0;
  }
}

export class TelemetryDiagnosticsService {
  private readonly ring: FixedPointRingBuffer;
  private droppedSignals = 0;

  constructor(
    private readonly hlc: BoundedHlcClock,
    private readonly clock: ClockProvider,
    capacity = 1_024
  ) {
    this.ring = new FixedPointRingBuffer(capacity);
  }

  recordLatencyFixed(valueFixed: number, attributes?: TelemetryAttributes): Result<TelemetryAttributes, TelemetryError> {
    if (!Number.isFinite(valueFixed) || valueFixed < 0) {
      this.droppedSignals++;
      return err({ code: "TELEMETRY_INVALID_CONFIG", message: "valueFixed must be >= 0" });
    }
    this.ring.push(valueFixed);
    const safe = attributes !== undefined ? (redactObject(attributes) as TelemetryAttributes) : {};
    return ok(safe);
  }

  async buildReport(
    reportId: string,
    slo: SloThreshold,
    rawDetail?: string
  ): Promise<RealTimeDiagnosticReport> {
    const p95 = this.ring.p95Fixed();
    const overallStatus = evaluateSlo(slo, p95);
    const overallScoreFixed = overallStatus === "healthy" ? FIXED_SCALE : overallStatus === "degraded" ? 6_000 : 2_000;
    const details = rawDetail !== undefined ? [scanAndRedactString(rawDetail)] : [];
    const base = {
      schemaVersion: TELEMETRY_DIAGNOSTICS_SCHEMA_VERSION,
      reportId,
      generatedAtMs: this.clock.nowMs(),
      hlcTimestamp: formatHlcStamp(this.hlc.now()),
      overallStatus,
      overallScoreFixed,
      droppedSignals: this.droppedSignals,
      details
    };
    const digest = await digestHex("SHA-256", canonicalJson(base));
    return { ...base, digestHex: digest };
  }

  dispose(): void {
    this.ring.dispose();
  }
}

export * from "./tracer.js";
