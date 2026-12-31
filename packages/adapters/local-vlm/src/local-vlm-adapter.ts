// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { digestHex, timingSafeEqualHex, zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  createVlmError,
  type VlmBackendKind,
  type VlmBackendPort,
  type VlmError,
  type VlmInferenceResult,
  type VlmLoadedArtifact,
  type VlmModelDescriptor,
  type VlmModelLoaderPort,
  type VlmPromptEnvelope,
  type VlmStreamEnvelope
} from "@lexsank/core-vlm";

export interface VlmShardSpec {
  readonly role: "vision_encoder" | "projector" | "decoder" | "tokenizer" | "config";
  readonly expectedDigestHex: string;
  readonly maxSizeBytes: number;
}

export class LocalVlmModelLoader implements VlmModelLoaderPort {
  private readonly readBytes: (modelId: string, ctx: ExecutionContext) => Promise<Result<Uint8Array, VlmError>>;
  private readonly maxSizeBytes: number;

  public constructor(
    readBytes: (modelId: string, ctx: ExecutionContext) => Promise<Result<Uint8Array, VlmError>>,
    maxSizeBytes = 2 * 1024 * 1024 * 1024
  ) {
    this.readBytes = readBytes;
    this.maxSizeBytes = maxSizeBytes;
  }

  public async verifyAndLoad(
    modelId: string,
    expectedSha256Hex: string,
    ctx: ExecutionContext
  ): Promise<Result<VlmLoadedArtifact, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createVlmError("VLM_ABORTED", active.error.message));
    const rawRes = await this.readBytes(modelId, ctx);
    if (!rawRes.ok) return rawRes;
    const raw = rawRes.value;
    if (raw.byteLength === 0 || raw.byteLength > this.maxSizeBytes) {
      zeroize(raw);
      return err(createVlmError("VLM_BUDGET_EXCEEDED", "VLM artifact size outside permitted bounds."));
    }
    const actual = await digestHex("SHA-256", raw);
    if (!timingSafeEqualHex(expectedSha256Hex, actual)) {
      zeroize(raw);
      return err(
        createVlmError("VLM_INTEGRITY_MISMATCH", "SHA-256 mismatch for VLM model artifact.", {
          details: { modelId }
        })
      );
    }
    return ok({ modelId, sha256Hex: actual, byteLength: raw.byteLength });
  }
}

export interface LocalVlmRuntimeBridge {
  initialize(ctx: ExecutionContext): Promise<Result<void, VlmError>>;
  infer(prompt: VlmPromptEnvelope, ctx: ExecutionContext): Promise<Result<VlmInferenceResult, VlmError>>;
  inferStream(prompt: VlmPromptEnvelope, ctx: ExecutionContext): AsyncIterable<Result<VlmStreamEnvelope, VlmError>>;
  reset(ctx: ExecutionContext): Promise<Result<void, VlmError>>;
  dispose(): Promise<void>;
}

export interface LocalVlmAdapterOptions {
  readonly descriptor: VlmModelDescriptor;
  readonly backendKind: VlmBackendKind;
  readonly runtime: LocalVlmRuntimeBridge;
}

export class LocalVlmAdapter implements VlmBackendPort {
  public readonly descriptor: VlmModelDescriptor;
  public readonly backendKind: VlmBackendKind;
  private readonly runtime: LocalVlmRuntimeBridge;
  private initialized = false;
  private disposed = false;

  public constructor(options: LocalVlmAdapterOptions) {
    this.descriptor = options.descriptor;
    this.backendKind = options.backendKind;
    this.runtime = options.runtime;
  }

  public async initialize(ctx: ExecutionContext): Promise<Result<void, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createVlmError("VLM_ABORTED", active.error.message));
    if (this.disposed) return err(createVlmError("VLM_DISPOSED", "LocalVlmAdapter is disposed."));
    const res = await this.runtime.initialize(ctx);
    if (res.ok) this.initialized = true;
    return res;
  }

  public async infer(prompt: VlmPromptEnvelope, ctx: ExecutionContext): Promise<Result<VlmInferenceResult, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createVlmError("VLM_ABORTED", active.error.message));
    if (this.disposed) return err(createVlmError("VLM_DISPOSED", "LocalVlmAdapter is disposed."));
    if (!this.initialized) return err(createVlmError("VLM_MODEL_LOAD_FAILED", "LocalVlmAdapter not initialized."));
    return this.runtime.infer(prompt, ctx);
  }

  public async *inferStream(
    prompt: VlmPromptEnvelope,
    ctx: ExecutionContext
  ): AsyncIterable<Result<VlmStreamEnvelope, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      yield err(createVlmError("VLM_ABORTED", active.error.message));
      return;
    }
    if (this.disposed || !this.initialized) {
      yield err(createVlmError("VLM_MODEL_LOAD_FAILED", "LocalVlmAdapter not ready for streaming."));
      return;
    }
    yield* this.runtime.inferStream(prompt, ctx);
  }

  public async reset(ctx: ExecutionContext): Promise<Result<void, VlmError>> {
    if (this.disposed) return err(createVlmError("VLM_DISPOSED", "LocalVlmAdapter is disposed."));
    return this.runtime.reset(ctx);
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    await this.runtime.dispose();
  }
}
