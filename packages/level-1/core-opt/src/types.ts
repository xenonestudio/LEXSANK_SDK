// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { OptError } from "./errors.js";

export type DeviceClass =
  | "mcu-avr"
  | "mcu-arm"
  | "mcu-esp32"
  | "router-embedded"
  | "sbc"
  | "edge-generic";

export type OptProfile =
  | "ultra-low"
  | "constrained"
  | "balanced"
  | "sbc"
  | "performance";

export type MemoryPressureLevel =
  | "nominal"
  | "soft"
  | "moderate"
  | "critical"
  | "emergency";

export type DegradationMode =
  | "nominal"
  | "throttled"
  | "compressed"
  | "shedding"
  | "safe-mode";

export interface McuConstraintProfile {
  readonly deviceClass: DeviceClass;
  readonly profile: OptProfile;
  readonly maxHeapBytes: number;
  readonly minFreeStackBytes: number;
  readonly maxHeapFragmentationPct: number;
  readonly psramBytes: number;
  readonly allowDynamicCompression: boolean;
  readonly allowDiskSpill: boolean;
  readonly maxBatchSize: number;
  readonly maxConcurrency: number;
  readonly evictionStrategy: "drop-oldest" | "lru" | "lfu" | "ttl";
}

export interface DegradationPlan {
  readonly mode: DegradationMode;
  readonly pressure: MemoryPressureLevel;
  readonly targetDeviceClass: DeviceClass;
  readonly maxConcurrency: number;
  readonly maxBatchSize: number;
  readonly enableCompression: boolean;
  readonly triggerAggressiveGc: boolean;
  readonly dropNonCriticalTelemetry: boolean;
  readonly reason: string;
  readonly evaluatedAtMs: number;
}

export interface McuMemorySnapshot {
  readonly freeHeapBytes: number;
  readonly totalHeapBytes: number;
  readonly largestFreeBlockBytes: number;
  readonly freeStackBytes: number;
  readonly freePsramBytes?: number;
  readonly capturedAtMs: number;
}

export interface McuProbePort {
  readonly deviceClass: DeviceClass;
  sampleMemory(ctx: ExecutionContext, clock: ClockProvider): Promise<Result<McuMemorySnapshot, OptError>>;
}

export interface CompressionCodecPort {
  readonly name: string;
  compress(input: Uint8Array, ctx: ExecutionContext): Promise<Result<Uint8Array, OptError>>;
  decompress(input: Uint8Array, ctx: ExecutionContext): Promise<Result<Uint8Array, OptError>>;
}

export interface GcCoordinatorPort {
  requestSweep(level: MemoryPressureLevel, ctx: ExecutionContext): Promise<Result<number, OptError>>;
}

export const DEFAULT_MCU_PROFILES: Readonly<Record<DeviceClass, McuConstraintProfile>> = {
  "mcu-avr": {
    deviceClass: "mcu-avr",
    profile: "ultra-low",
    maxHeapBytes: 1_536,
    minFreeStackBytes: 256,
    maxHeapFragmentationPct: 0,
    psramBytes: 0,
    allowDynamicCompression: false,
    allowDiskSpill: false,
    maxBatchSize: 1,
    maxConcurrency: 1,
    evictionStrategy: "drop-oldest"
  },
  "mcu-arm": {
    deviceClass: "mcu-arm",
    profile: "constrained",
    maxHeapBytes: 65_536,
    minFreeStackBytes: 4_096,
    maxHeapFragmentationPct: 20,
    psramBytes: 0,
    allowDynamicCompression: true,
    allowDiskSpill: false,
    maxBatchSize: 8,
    maxConcurrency: 1,
    evictionStrategy: "lru"
  },
  "mcu-esp32": {
    deviceClass: "mcu-esp32",
    profile: "constrained",
    maxHeapBytes: 180_000,
    minFreeStackBytes: 8_192,
    maxHeapFragmentationPct: 25,
    psramBytes: 0,
    allowDynamicCompression: true,
    allowDiskSpill: false,
    maxBatchSize: 16,
    maxConcurrency: 2,
    evictionStrategy: "lru"
  },
  "router-embedded": {
    deviceClass: "router-embedded",
    profile: "balanced",
    maxHeapBytes: 64 * 1024 * 1024,
    minFreeStackBytes: 1024 * 1024,
    maxHeapFragmentationPct: 35,
    psramBytes: 0,
    allowDynamicCompression: true,
    allowDiskSpill: false,
    maxBatchSize: 64,
    maxConcurrency: 4,
    evictionStrategy: "ttl"
  },
  "sbc": {
    deviceClass: "sbc",
    profile: "sbc",
    maxHeapBytes: 256 * 1024 * 1024,
    minFreeStackBytes: 4 * 1024 * 1024,
    maxHeapFragmentationPct: 40,
    psramBytes: 0,
    allowDynamicCompression: true,
    allowDiskSpill: true,
    maxBatchSize: 256,
    maxConcurrency: 8,
    evictionStrategy: "lru"
  },
  "edge-generic": {
    deviceClass: "edge-generic",
    profile: "balanced",
    maxHeapBytes: 32 * 1024 * 1024,
    minFreeStackBytes: 512 * 1024,
    maxHeapFragmentationPct: 30,
    psramBytes: 0,
    allowDynamicCompression: true,
    allowDiskSpill: false,
    maxBatchSize: 32,
    maxConcurrency: 2,
    evictionStrategy: "lru"
  }
};
