// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export type SlmDeviceClass = "cpu" | "gpu" | "npu" | "hybrid" | "wasm" | "unknown";

export type SlmThermalState = "nominal" | "fair" | "serious" | "critical" | "unknown";

export interface SlmTokenUsage {
  readonly promptTokens: number;
  readonly reasoningTokens: number;
  readonly contentTokens: number;
  readonly totalTokens: number;
  readonly cachedPromptTokens?: number;
}

export interface SlmLatencyMetrics {
  readonly queueWaitMs?: number;
  readonly prefillMs: number;
  readonly timeToFirstTokenMs: number;
  readonly timeToFirstContentTokenMs?: number;
  readonly decodeMs: number;
  readonly totalElapsedMs: number;
  readonly promptTokensPerSec?: number;
  readonly decodeTokensPerSec?: number;
}

export interface SlmMemoryMetrics {
  readonly modelWeightsBytes?: number;
  readonly hostRamUsedBytes?: number;
  readonly hostRamAvailableBytes?: number;
  readonly deviceVramUsedBytes?: number;
  readonly deviceVramTotalBytes?: number;
  readonly kvCacheUsedBytes?: number;
  readonly kvCacheCapacityBytes?: number;
  readonly kvCacheSlotsUsed?: number;
  readonly kvCacheSlotsTotal?: number;
}

export interface SlmThermalMetrics {
  readonly state: SlmThermalState;
  readonly deviceTemperatureC?: number;
  readonly powerDrawWatts?: number;
  readonly throttled: boolean;
}

export interface SlmResourceTelemetrySnapshot {
  readonly schemaVersion: 1;
  readonly capturedAtMs: number;
  readonly deviceClass: SlmDeviceClass;
  readonly modelFamily: string;
  readonly modelId: string;
  readonly quantization?: string;
  readonly usage: SlmTokenUsage;
  readonly latency: SlmLatencyMetrics;
  readonly memory: SlmMemoryMetrics;
  readonly thermal?: SlmThermalMetrics;
}

export interface SlmResourceBudget {
  readonly maxHostRamBytes?: number;
  readonly maxDeviceVramBytes?: number;
  readonly maxKvCacheBytes?: number;
  readonly maxDecodeMs?: number;
  readonly abortOnThermalCritical?: boolean;
}
