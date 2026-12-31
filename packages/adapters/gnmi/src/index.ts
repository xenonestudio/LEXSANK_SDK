// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { ok, type Result, type KernelError } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export type GnmiSubscriptionMode = "SAMPLE" | "ON_CHANGE" | "TARGET_DEFINED";

export interface GnmiTelemetryEvent {
  readonly timestampNs: bigint;
  readonly ingestTimeMs: number;
  readonly targetId: string;
  readonly subscriptionName: string;
  readonly mode: GnmiSubscriptionMode;
  readonly path: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly metricValue: number | string | boolean;
  readonly ratePerSec?: number;
}

export function normalizeYangPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "");
}

/**
 * gNMI Streaming Telemetry processor (t556):
 * - Flattens/normalizes YANG paths
 * - Deduplicates repeated ON_CHANGE events
 * - Computes monotonic counter rate/sec
 */
export class GnmiTelemetryProcessor {
  private readonly clock: ClockProvider;
  private readonly lastOnChange = new Map<string, string>();
  private readonly lastCounters = new Map<string, { readonly value: number; readonly tsMs: number }>();

  public constructor(clock: ClockProvider) {
    this.clock = clock;
  }

  public ingest(input: {
    readonly timestampNs: bigint;
    readonly targetId: string;
    readonly subscriptionName: string;
    readonly mode: GnmiSubscriptionMode;
    readonly rawPath: string;
    readonly tags?: Readonly<Record<string, string>>;
    readonly metricValue: number | string | boolean;
    readonly isMonotonicCounter?: boolean;
  }): Result<GnmiTelemetryEvent | null, KernelError> {
    const path = normalizeYangPath(input.rawPath);
    const tags = input.tags ?? {};
    const key = `${input.targetId}|${path}|${canonicalJson(tags)}`;
    const ingestTimeMs = this.clock.nowMs();

    if (input.mode === "ON_CHANGE") {
      const encoded = canonicalJson(input.metricValue);
      if (this.lastOnChange.get(key) === encoded) {
        return ok(null);
      }
      this.lastOnChange.set(key, encoded);
    }

    let ratePerSec: number | undefined;
    if (input.isMonotonicCounter && typeof input.metricValue === "number") {
      const prev = this.lastCounters.get(key);
      if (prev && ingestTimeMs > prev.tsMs && input.metricValue >= prev.value) {
        ratePerSec = ((input.metricValue - prev.value) / (ingestTimeMs - prev.tsMs)) * 1000;
      }
      this.lastCounters.set(key, { value: input.metricValue, tsMs: ingestTimeMs });
    }

    return ok({
      timestampNs: input.timestampNs,
      ingestTimeMs,
      targetId: input.targetId,
      subscriptionName: input.subscriptionName,
      mode: input.mode,
      path,
      tags,
      metricValue: input.metricValue,
      ...(ratePerSec !== undefined ? { ratePerSec } : {})
    });
  }
}
