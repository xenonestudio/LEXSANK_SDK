// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import {
  createAsrError,
  type AsrBackendPort,
  type AsrCapabilities,
  type AsrError,
  type AsrTranscriptResult,
  type AudioChunkInput
} from "@lexsank/core-asr";
import { zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export type TinyAsrExecutionMode = "wasm" | "native";

export interface TinyAsrRuntimeBridge {
  init(ctx: ExecutionContext): Promise<Result<void, AsrError>>;
  pushPcmFloat32(pcm: Float32Array, sampleRateHz: number, ctx: ExecutionContext, languageHint?: string): Promise<Result<AsrTranscriptResult | null, AsrError>>;
  finalize(ctx: ExecutionContext): Promise<Result<AsrTranscriptResult, AsrError>>;
  reset(): Promise<Result<void, AsrError>>;
  dispose(): Promise<Result<void, AsrError>>;
}

export interface TinyAsrAdapterOptions {
  readonly mode: TinyAsrExecutionMode;
  readonly runtime: TinyAsrRuntimeBridge;
  readonly capabilities?: Partial<AsrCapabilities>;
  readonly maxAudioChunkSamples?: number;
}

export function normalizePcmToFloat32(chunk: AudioChunkInput): Float32Array {
  if (chunk.pcm instanceof Float32Array) {
    return chunk.pcm;
  }
  const out = new Float32Array(chunk.pcm.length);
  for (let i = 0; i < chunk.pcm.length; i++) {
    out[i] = (chunk.pcm[i] ?? 0) / 32768;
  }
  return out;
}

export class TinyAsrAdapter implements AsrBackendPort {
  public readonly mode: TinyAsrExecutionMode;
  public readonly capabilities: AsrCapabilities;
  private readonly runtime: TinyAsrRuntimeBridge;
  private readonly maxAudioChunkSamples: number;
  private initialized = false;
  private disposed = false;

  public constructor(options: TinyAsrAdapterOptions) {
    this.mode = options.mode;
    this.runtime = options.runtime;
    this.maxAudioChunkSamples = options.maxAudioChunkSamples ?? 16000 * 30;
    this.capabilities = {
      streaming: true,
      secondPass: true,
      wordTimestamps: true,
      vad: true,
      languageId: true,
      supportedSampleRatesHz: [16000],
      maxChannels: 1,
      supportsLanguageHint: true,
      supportsHotwords: false,
      adapterName: `tinyasr-${options.mode}`,
      adapterVersion: "0.3.2",
      ...(options.capabilities ?? {})
    };
  }

  public async init(ctx: ExecutionContext): Promise<Result<void, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createAsrError("ASR_ABORTED", active.error.message));
    if (this.disposed) return err(createAsrError("ASR_MODEL_NOT_LOADED", "TinyASR adapter is disposed."));
    const res = await this.runtime.init(ctx);
    if (res.ok) this.initialized = true;
    return res;
  }

  public async pushAudio(
    chunk: AudioChunkInput,
    ctx: ExecutionContext,
    languageHint?: string
  ): Promise<Result<AsrTranscriptResult | null, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createAsrError("ASR_ABORTED", active.error.message));
    if (!this.initialized || this.disposed) {
      return err(createAsrError("ASR_MODEL_NOT_LOADED", "TinyASR adapter is not initialized."));
    }
    if (chunk.sampleRateHz !== 16000 || chunk.channels !== 1) {
      return err(createAsrError("ASR_INVALID_AUDIO", "TinyASR requires 16 kHz mono audio."));
    }
    if (chunk.pcm.length > this.maxAudioChunkSamples) {
      return err(createAsrError("ASR_LIMIT_EXCEEDED", "Audio chunk exceeds maxAudioChunkSamples."));
    }
    const f32 = normalizePcmToFloat32(chunk);
    const shouldZero = chunk.pcm instanceof Int16Array;
    try {
      return await this.runtime.pushPcmFloat32(f32, chunk.sampleRateHz, ctx, languageHint);
    } finally {
      if (shouldZero) {
        zeroize(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
      }
    }
  }

  public async finalize(ctx: ExecutionContext): Promise<Result<AsrTranscriptResult, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createAsrError("ASR_ABORTED", active.error.message));
    if (!this.initialized || this.disposed) {
      return err(createAsrError("ASR_MODEL_NOT_LOADED", "TinyASR adapter is not initialized."));
    }
    return this.runtime.finalize(ctx);
  }

  public async reset(): Promise<Result<void, AsrError>> {
    if (this.disposed) return err(createAsrError("ASR_MODEL_NOT_LOADED", "TinyASR adapter is disposed."));
    return this.runtime.reset();
  }

  public async dispose(): Promise<Result<void, AsrError>> {
    if (this.disposed) return ok(undefined);
    this.disposed = true;
    this.initialized = false;
    return this.runtime.dispose();
  }
}
