// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type {
  DegradationMode,
  DegradationPlan,
  McuConstraintProfile,
  McuMemorySnapshot,
  MemoryPressureLevel
} from "./types.js";

export function computeHeapFragmentationPct(snapshot: McuMemorySnapshot): number {
  if (snapshot.freeHeapBytes <= 0) return 100;
  const clampedLargest = Math.min(snapshot.freeHeapBytes, Math.max(0, snapshot.largestFreeBlockBytes));
  return Math.round(((snapshot.freeHeapBytes - clampedLargest) / snapshot.freeHeapBytes) * 100);
}

export function evaluateDegradationPlan(
  profile: McuConstraintProfile,
  snapshot: McuMemorySnapshot,
  clock: ClockProvider = new SystemClock()
): DegradationPlan {
  const evaluatedAtMs = clock.nowMs();
  const usedRatio =
    snapshot.totalHeapBytes > 0
      ? Math.max(0, Math.min(1, 1 - snapshot.freeHeapBytes / snapshot.totalHeapBytes))
      : 1;
  const fragPct = computeHeapFragmentationPct(snapshot);

  // Stack guard always takes highest priority on MCUs
  if (snapshot.freeStackBytes < profile.minFreeStackBytes) {
    return {
      mode: "safe-mode",
      pressure: "emergency",
      targetDeviceClass: profile.deviceClass,
      maxConcurrency: 1,
      maxBatchSize: 1,
      enableCompression: false,
      triggerAggressiveGc: true,
      dropNonCriticalTelemetry: true,
      reason: "STACK_GUARD_TRIGGERED",
      evaluatedAtMs
    };
  }

  let pressure: MemoryPressureLevel = "nominal";
  let mode: DegradationMode = "nominal";
  let reason = "WITHIN_BUDGET";

  if (usedRatio >= 0.92) {
    pressure = "emergency";
    mode = "safe-mode";
    reason = "HEAP_EMERGENCY";
  } else if (usedRatio >= 0.82 || (profile.maxHeapFragmentationPct > 0 && fragPct > profile.maxHeapFragmentationPct)) {
    pressure = "critical";
    mode = "shedding";
    reason = usedRatio >= 0.82 ? "HEAP_CRITICAL" : "HEAP_FRAGMENTATION_CRITICAL";
  } else if (usedRatio >= 0.70) {
    pressure = "moderate";
    mode = profile.allowDynamicCompression ? "compressed" : "throttled";
    reason = "HEAP_MODERATE";
  } else if (usedRatio >= 0.55) {
    pressure = "soft";
    mode = "throttled";
    reason = "HEAP_SOFT";
  }

  const maxConcurrency =
    mode === "nominal"
      ? profile.maxConcurrency
      : mode === "throttled" || mode === "compressed"
        ? Math.max(1, Math.floor(profile.maxConcurrency / 2))
        : 1;

  const maxBatchSize =
    mode === "nominal"
      ? profile.maxBatchSize
      : mode === "throttled" || mode === "compressed"
        ? Math.max(1, Math.floor(profile.maxBatchSize / 2))
        : 1;

  return {
    mode,
    pressure,
    targetDeviceClass: profile.deviceClass,
    maxConcurrency,
    maxBatchSize,
    enableCompression: profile.allowDynamicCompression && (mode === "compressed" || mode === "shedding"),
    triggerAggressiveGc: pressure === "critical" || pressure === "emergency",
    dropNonCriticalTelemetry: pressure === "critical" || pressure === "emergency",
    reason,
    evaluatedAtMs
  };
}
