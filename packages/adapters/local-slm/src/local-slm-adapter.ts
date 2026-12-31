// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { digestHex, timingSafeEqualHex, zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  createSlmError,
  type SlmBackendPort,
  type SlmCapabilities,
  type SlmError,
  type SlmModelArtifactDescriptor,
  type SlmModelLoaderPort,
  type SlmPromptRequest,
  type SlmStreamPayload
} from "@lexsank/core-slm";

export type LocalSlmEngineKind = "webgpu" | "wasm" | "cpp-gguf";

export interface LocalSlmRuntimeBridge {
  load(descriptor: SlmModelArtifactDescriptor, ctx: ExecutionContext): Promise<Result<void, SlmError>>;
  generateStream(
    request: SlmPromptRequest,
    onEvent: (event: SlmStreamPayload) => void,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>>;
  reset(ctx: ExecutionContext): Promise<Result<void, SlmError>>;
  dispose(): Promise<void>;
}

export class LocalSlmModelLoader implements SlmModelLoaderPort {
  private readonly artifacts: ReadonlyMap<string, SlmModelArtifactDescriptor>;
  private readonly readBytes: (modelId: string, ctx: ExecutionContext) => Promise<Result<Uint8Array, SlmError>>;

  public constructor(
    artifacts: readonly SlmModelArtifactDescriptor[],
    readBytes: (modelId: string, ctx: ExecutionContext) => Promise<Result<Uint8Array, SlmError>>
  ) {
    this.artifacts = new Map(artifacts.map((a) => [a.modelId, a]));
    this.readBytes = readBytes;
  }

  public async resolveArtifact(
    modelId: string,
    ctx: ExecutionContext
  ): Promise<Result<SlmModelArtifactDescriptor, SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createSlmError("SLM_ABORTED", active.error.message));
    const found = this.artifacts.get(modelId);
    if (!found) {
      return err(createSlmError("SLM_MODEL_NOT_LOADED", `Unknown SLM modelId: ${modelId}`));
    }
    return ok(found);
  }

  public async verifyIntegrity(
    descriptor: SlmModelArtifactDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createSlmError("SLM_ABORTED", active.error.message));
    const bytesRes = await this.readBytes(descriptor.modelId, ctx);
    if (!bytesRes.ok) return bytesRes;
    const raw = bytesRes.value;
    try {
      const actual = await digestHex("SHA-256", raw);
      if (!timingSafeEqualHex(descriptor.digestHex, actual)) {
        return err(
          createSlmError("SLM_MODEL_INTEGRITY_FAILED", "SHA-256 mismatch for local SLM artifact.", {
            details: { modelId: descriptor.modelId }
          })
        );
      }
      return ok(undefined);
    } finally {
      zeroize(raw);
    }
  }
}

export interface LocalSlmAdapterOptions {
  readonly engine: LocalSlmEngineKind;
  readonly runtime: LocalSlmRuntimeBridge;
  readonly capabilities?: Partial<SlmCapabilities>;
  readonly maxContextLength?: number;
}

export class LocalSlmAdapter implements SlmBackendPort {
  public readonly backendId: string;
  private readonly runtime: LocalSlmRuntimeBridge;
  private readonly caps: SlmCapabilities;
  private loaded = false;
  private disposed = false;

  public constructor(options: LocalSlmAdapterOptions) {
    this.backendId = `local-slm-${options.engine}`;
    this.runtime = options.runtime;
    this.caps = {
      streaming: true,
      reasoning: true,
      toolCalling: true,
      structuredJson: true,
      kvCacheReuse: true,
      adapterName: this.backendId,
      adapterVersion: "0.3.2",
      maxContextLength: options.maxContextLength ?? 8_192,
      ...(options.capabilities ?? {})
    };
  }

  public capabilities(): SlmCapabilities {
    return this.caps;
  }

  public async load(
    descriptor: SlmModelArtifactDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createSlmError("SLM_ABORTED", active.error.message));
    if (this.disposed) return err(createSlmError("SLM_INVALID_STATE", "LocalSlmAdapter is disposed."));
    const res = await this.runtime.load(descriptor, ctx);
    if (res.ok) this.loaded = true;
    return res;
  }

  public async generateStream(
    request: SlmPromptRequest,
    onEvent: (event: SlmStreamPayload) => void,
    ctx: ExecutionContext
  ): Promise<Result<void, SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createSlmError("SLM_ABORTED", active.error.message));
    if (!this.loaded || this.disposed) {
      return err(createSlmError("SLM_MODEL_NOT_LOADED", "LocalSlmAdapter model is not loaded."));
    }
    return this.runtime.generateStream(request, onEvent, ctx);
  }

  public async reset(ctx: ExecutionContext): Promise<Result<void, SlmError>> {
    if (this.disposed) return err(createSlmError("SLM_INVALID_STATE", "LocalSlmAdapter is disposed."));
    return this.runtime.reset(ctx);
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.loaded = false;
    await this.runtime.dispose();
  }
}
