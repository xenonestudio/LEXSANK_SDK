// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { BackendDescriptor, Precision, ThermalState, WorkloadProfile } from "../types.js";

export interface MitigationPlan {
  readonly activePrecision: Precision;
  readonly maxBatchSize: number;
  readonly maxConcurrency: number;
  readonly shouldMigrate: boolean;
  readonly reasonCode: string;
}

const PRECISION_LADDER: readonly Precision[] = ["fp32", "bf16", "fp16", "int8", "int4"];

function downgradePrecision(
  current: Precision,
  backend: BackendDescriptor,
  workload: WorkloadProfile
): Precision {
  if (!workload.allowDegradedPrecision) return current;
  const startIdx = PRECISION_LADDER.indexOf(current);
  if (startIdx < 0) return current;
  for (let i = startIdx + 1; i < PRECISION_LADDER.length; i++) {
    const candidate = PRECISION_LADDER[i];
    if (
      candidate !== undefined &&
      backend.supportedPrecisions.includes(candidate) &&
      (workload.fallbackPrecisions.includes(candidate) || candidate === workload.preferredPrecision)
    ) {
      return candidate;
    }
  }
  return current;
}

export function planThermalMitigation(
  backend: BackendDescriptor,
  workload: WorkloadProfile,
  resolvedPrecision: Precision,
  thermalState: ThermalState,
  baseBatchSize = 4,
  baseConcurrency = 2
): MitigationPlan {
  if (thermalState === "nominal") {
    return {
      activePrecision: resolvedPrecision,
      maxBatchSize: Math.max(1, baseBatchSize),
      maxConcurrency: Math.max(1, baseConcurrency),
      shouldMigrate: false,
      reasonCode: "NOMINAL"
    };
  }
  if (thermalState === "elevated") {
    return {
      activePrecision: resolvedPrecision,
      maxBatchSize: Math.max(1, Math.floor(baseBatchSize * 0.5)),
      maxConcurrency: 1,
      shouldMigrate: false,
      reasonCode: "THERMAL_ELEVATED_TRIM"
    };
  }
  if (thermalState === "throttled") {
    const downgraded = downgradePrecision(resolvedPrecision, backend, workload);
    return {
      activePrecision: downgraded,
      maxBatchSize: 1,
      maxConcurrency: 1,
      shouldMigrate: false,
      reasonCode: downgraded !== resolvedPrecision ? "THERMAL_THROTTLED_PRECISION_DOWN" : "THERMAL_THROTTLED_BATCH_MIN"
    };
  }
  if (thermalState === "critical") {
    return {
      activePrecision: resolvedPrecision,
      maxBatchSize: 1,
      maxConcurrency: 1,
      shouldMigrate: true,
      reasonCode: "THERMAL_CRITICAL_MIGRATE"
    };
  }
  return {
    activePrecision: resolvedPrecision,
    maxBatchSize: 1,
    maxConcurrency: 1,
    shouldMigrate: true,
    reasonCode: "THERMAL_EMERGENCY_SHED"
  };
}
