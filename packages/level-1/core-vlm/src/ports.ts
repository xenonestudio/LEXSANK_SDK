// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { VlmError } from "./errors.js";
import type {
  VlmBackendKind,
  VlmImageInput,
  VlmInferenceResult,
  VlmModelDescriptor,
  VlmPromptEnvelope,
  VlmResourceTelemetry,
  VlmStreamEnvelope
} from "./types.js";

export interface VlmLoadedArtifact {
  readonly modelId: string;
  readonly sha256Hex: string;
  readonly byteLength: number;
}

export interface VlmBackendPort {
  readonly descriptor: VlmModelDescriptor;
  readonly backendKind: VlmBackendKind;
  initialize(ctx: ExecutionContext): Promise<Result<void, VlmError>>;
  infer(
    prompt: VlmPromptEnvelope,
    ctx: ExecutionContext
  ): Promise<Result<VlmInferenceResult, VlmError>>;
  inferStream(
    prompt: VlmPromptEnvelope,
    ctx: ExecutionContext
  ): AsyncIterable<Result<VlmStreamEnvelope, VlmError>>;
  reset(ctx: ExecutionContext): Promise<Result<void, VlmError>>;
  dispose(): Promise<void>;
}

export interface VlmModelLoaderPort {
  verifyAndLoad(
    modelId: string,
    expectedSha256Hex: string,
    ctx: ExecutionContext
  ): Promise<Result<VlmLoadedArtifact, VlmError>>;
}

export interface VlmPreprocessPort {
  prepare(
    image: VlmImageInput,
    target: { readonly maxWidth: number; readonly maxHeight: number },
    ctx: ExecutionContext
  ): Promise<Result<VlmImageInput, VlmError>>;
}

export interface VlmTelemetryPort {
  record(telemetry: VlmResourceTelemetry): void;
}
