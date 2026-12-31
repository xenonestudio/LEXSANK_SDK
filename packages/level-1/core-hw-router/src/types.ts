// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export type BackendClass = "apple_m2" | "dgpu" | "igpu" | "npu" | "cpu";

export type AppleM2Lane = "m2_ane" | "m2_gpu" | "m2_cpu";

export type Precision = "fp32" | "fp16" | "bf16" | "int8" | "int4";

export type ThermalState =
  | "nominal"
  | "elevated"
  | "throttled"
  | "critical"
  | "emergency";

export type WorkloadModality = "asr" | "vlm" | "slm" | "vision" | "generic";

export type PowerSensitivity = "low" | "balanced" | "strict";

export interface MemoryEnvelope {
  readonly dedicatedTotalBytes: number;
  readonly dedicatedFreeBytes: number;
  readonly unifiedPool: boolean;
  readonly sharedPoolId?: string;
  readonly bandwidthGBps: number;
}

export interface BackendDescriptor {
  readonly backendId: string;
  readonly kind: BackendClass;
  readonly subLane?: AppleM2Lane;
  readonly runtime: string;
  readonly supportedPrecisions: readonly Precision[];
  readonly supportedOps: readonly string[];
  readonly supportsDynamicShapes: boolean;
  readonly memory: MemoryEnvelope;
  readonly ratedTdpWatts: number;
  readonly relativeThroughput: number;
  readonly priorityHint: number;
}

export interface ThermalSnapshot {
  readonly backendId: string;
  readonly timestampMs: number;
  readonly coreTempC: number;
  readonly skinTempC?: number;
  readonly powerDrawWatts?: number;
  readonly hardwareThrottling: boolean;
  readonly utilizationPct: number;
  readonly batteryPct?: number;
}

export interface WorkloadProfile {
  readonly workloadId: string;
  readonly modality: WorkloadModality;
  readonly requiredOps: readonly string[];
  readonly preferredPrecision: Precision;
  readonly fallbackPrecisions: readonly Precision[];
  readonly estimatedMemoryBytes: number;
  readonly dynamicShapes: boolean;
  readonly latencyBudgetMs: number;
  readonly powerSensitivity: PowerSensitivity;
  readonly allowDegradedPrecision: boolean;
  readonly allowCpuFallback: boolean;
}

export interface RoutingDecision {
  readonly selectedBackendId: string;
  readonly selectedKind: BackendClass;
  readonly activePrecision: Precision;
  readonly maxBatchSize: number;
  readonly maxConcurrency: number;
  readonly thermalState: ThermalState;
  readonly fallbackChain: readonly string[];
  readonly reasonCode: string;
  readonly decidedAtMs: number;
}

export interface RoutingAuditRecord {
  readonly workloadId: string;
  readonly fromBackendId?: string;
  readonly toBackendId?: string;
  readonly thermalState: ThermalState;
  readonly reasonCode: string;
  readonly decidedAtMs: number;
  readonly receiptDigest: string;
}

export interface ExecutionHint {
  readonly backendId: string;
  readonly kind: BackendClass;
  readonly activePrecision: Precision;
  readonly maxBatchSize: number;
  readonly maxConcurrency: number;
  readonly thermalState: ThermalState;
}
