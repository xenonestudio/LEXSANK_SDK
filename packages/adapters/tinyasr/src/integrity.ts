// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { createAsrError, type AsrError, type AsrModelDescriptor, type ModelLoaderPort } from "@lexsank/core-asr";
import { digestHex, timingSafeEqualHex, zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export interface ModelArtifactSpec {
  readonly id: string;
  readonly uri: string;
  readonly expectedDigestHex: string;
  readonly maxSizeBytes: number;
  readonly compressed: boolean;
}

export async function verifyModelBytes(
  rawBytes: Uint8Array,
  expectedDigestHex: string,
  maxSizeBytes: number,
  modelId: string,
  ctx: ExecutionContext
): Promise<Result<Uint8Array, AsrError>> {
  const active = assertActiveContext(ctx);
  if (!active.ok) {
    zeroize(rawBytes);
    return err(createAsrError("ASR_ABORTED", active.error.message));
  }
  if (rawBytes.byteLength === 0 || rawBytes.byteLength > maxSizeBytes) {
    zeroize(rawBytes);
    return err(
      createAsrError("ASR_LIMIT_EXCEEDED", "Model artifact size outside permitted bounds.", {
        details: { modelId, byteLength: rawBytes.byteLength, maxSizeBytes }
      })
    );
  }
  const actualHex = await digestHex("SHA-256", rawBytes);
  if (!timingSafeEqualHex(expectedDigestHex, actualHex)) {
    zeroize(rawBytes);
    return err(
      createAsrError("ASR_MODEL_INTEGRITY_FAILED", "SHA-256 digestHex mismatch for model artifact.", {
        details: { modelId }
      })
    );
  }
  return ok(rawBytes);
}

export class ModelIntegrityVerifier implements ModelLoaderPort {
  private readonly fetchBytes: (descriptor: AsrModelDescriptor, ctx: ExecutionContext) => Promise<Result<Uint8Array, AsrError>>;
  private readonly maxSizeBytes: number;

  public constructor(
    fetchBytes: (descriptor: AsrModelDescriptor, ctx: ExecutionContext) => Promise<Result<Uint8Array, AsrError>>,
    maxSizeBytes = 64 * 1024 * 1024
  ) {
    this.fetchBytes = fetchBytes;
    this.maxSizeBytes = maxSizeBytes;
  }

  public async load(descriptor: AsrModelDescriptor, ctx: ExecutionContext): Promise<Result<Uint8Array, AsrError>> {
    const raw = await this.fetchBytes(descriptor, ctx);
    if (!raw.ok) return raw;
    return verifyModelBytes(raw.value, descriptor.sha256Hex, Math.min(descriptor.sizeBytes, this.maxSizeBytes), descriptor.modelId, ctx);
  }
}
