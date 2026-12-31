// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { SlmError } from "../errors.js";
import type { SlmCapabilities } from "../features.js";
import type { SlmModelFamily, SlmModelProfile, SlmQuantization } from "../models.js";
import type { SlmMessage, SlmPromptRequest } from "../prompt.js";
import type { SlmStreamPayload } from "../stream.js";
import type {
  SlmMemoryMetrics,
  SlmResourceTelemetrySnapshot,
  SlmThermalMetrics
} from "../telemetry.js";

export interface SlmModelArtifactDescriptor {
  readonly modelId: string;
  readonly family: SlmModelFamily;
  readonly quantization?: SlmQuantization;
  readonly digestHex: string;
  readonly sizeBytes?: number;
  readonly contextLength: number;
  readonly version?: string;
}

export interface SlmModelLoaderPort {
  resolveArtifact(
    modelId: string,
    ctx: ExecutionContext
  ): Promise<Result<SlmModelArtifactDescriptor, SlmError>>;
  verifyIntegrity(
    descriptor: SlmModelArtifactDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>>;
}

export interface SlmTokenizerPort {
  countTokens(
    messages: readonly SlmMessage[],
    ctx: ExecutionContext
  ): Promise<Result<number, SlmError>>;
  applyChatTemplate(
    request: SlmPromptRequest,
    profile: SlmModelProfile,
    ctx: ExecutionContext
  ): Promise<Result<string, SlmError>>;
}

export interface SlmBackendPort {
  readonly backendId: string;
  capabilities(): SlmCapabilities;
  load(
    descriptor: SlmModelArtifactDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>>;
  generateStream(
    request: SlmPromptRequest,
    onEvent: (event: SlmStreamPayload) => void,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>>;
  reset(ctx: ExecutionContext): Promise<Result<void, SlmError>>;
  dispose(): Promise<void>;
}

export interface SlmResourceMonitorPort {
  sampleMemory(ctx: ExecutionContext): Promise<Result<SlmMemoryMetrics, SlmError>>;
  sampleThermal(ctx: ExecutionContext): Promise<Result<SlmThermalMetrics, SlmError>>;
}

export interface SlmTelemetryPort {
  emitSnapshot(snapshot: SlmResourceTelemetrySnapshot): void;
  emitError(error: SlmError, requestId?: string): void;
}
