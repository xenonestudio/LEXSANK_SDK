// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { AsrError } from "../errors.js";
import type {
  AsrCapabilities,
  AsrModelDescriptor,
  AsrSessionMetrics,
  AsrTranscriptResult,
  AudioChunkInput,
  LanguageDetection
} from "../types.js";

export interface AsrBackendPort {
  readonly capabilities: AsrCapabilities;
  init(ctx: ExecutionContext): Promise<Result<void, AsrError>>;
  pushAudio(
    chunk: AudioChunkInput,
    ctx: ExecutionContext,
    languageHint?: string
  ): Promise<Result<AsrTranscriptResult | null, AsrError>>;
  finalize(ctx: ExecutionContext): Promise<Result<AsrTranscriptResult, AsrError>>;
  reset(): Promise<Result<void, AsrError>>;
  dispose(): Promise<Result<void, AsrError>>;
}

export interface VadPort {
  readonly isReady: boolean;
  init?(ctx: ExecutionContext): Promise<Result<void, AsrError>>;
  hasSpeech(chunk: AudioChunkInput, ctx: ExecutionContext): Promise<Result<boolean, AsrError>>;
  reset?(): Promise<Result<void, AsrError>>;
  dispose?(): Promise<Result<void, AsrError>>;
}

export interface LanguageIdPort {
  readonly isReady: boolean;
  init?(ctx: ExecutionContext): Promise<Result<void, AsrError>>;
  detect(chunk: AudioChunkInput, ctx: ExecutionContext): Promise<Result<LanguageDetection, AsrError>>;
  reset?(): Promise<Result<void, AsrError>>;
  dispose?(): Promise<Result<void, AsrError>>;
}

export interface ModelLoaderPort {
  load(
    descriptor: AsrModelDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<Uint8Array, AsrError>>;
}

export interface AsrTelemetryPort {
  onMetrics?(sessionId: string, metrics: AsrSessionMetrics): void;
  onError?(sessionId: string, error: AsrError): void;
}
