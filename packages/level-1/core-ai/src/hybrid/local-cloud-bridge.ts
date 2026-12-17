// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";

export type HybridExecutionMode =
  | "LOCAL_ONLY"
  | "CLOUD_ONLY"
  | "LOCAL_FIRST_WITH_CLOUD_FALLBACK";

export interface ModelArtifactManifest {
  readonly modelId: string;
  readonly format: "GGUF" | "ONNX" | "SAFETENSORS";
  readonly chunkSha256HexList: readonly string[];
  readonly totalBytes: number;
}

export class SecureModelArtifactVerifier {
  public async verifyChunks(
    manifest: ModelArtifactManifest,
    chunks: readonly Uint8Array[]
  ): Promise<Result<void, { code: string; message: string }>> {
    if (chunks.length !== manifest.chunkSha256HexList.length) {
      return err({
        code: "CHUNK_COUNT_MISMATCH",
        message: "Cantidad de fragmentos no coincide con el manifiesto.",
      });
    }
    let total = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]!;
      total += chunk.byteLength;
      const actualHex = await digestHex("SHA-256", chunk);
      if (!timingSafeEqualHex(actualHex, manifest.chunkSha256HexList[i]!)) {
        return err({
          code: "CHUNK_HASH_MISMATCH",
          message: `Hash SHA-256 invalido en fragmento ${i}.`,
        });
      }
    }
    if (total !== manifest.totalBytes) {
      return err({
        code: "TOTAL_SIZE_MISMATCH",
        message: "Tamano total verificado no coincide con el manifiesto.",
      });
    }
    return ok(undefined);
  }
}

export interface SanitizedPromptResult {
  readonly sanitizedText: string;
  readonly redactionsApplied: number;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;
const API_KEY_RE = /\b(sk|lgm|pk)_[A-Za-z0-9_-]{12,}\b/g;

export class CloudPromptSanitizationPipeline {
  public sanitize(rawPrompt: string): SanitizedPromptResult {
    let count = 0;
    const replace = (text: string, re: RegExp, token: string): string =>
      text.replace(re, () => {
        count++;
        return token;
      });
    let out = replace(rawPrompt, EMAIL_RE, "[REDACTED_EMAIL]");
    out = replace(out, BEARER_RE, "Bearer [REDACTED_TOKEN]");
    out = replace(out, API_KEY_RE, "[REDACTED_API_KEY]");
    return { sanitizedText: out, redactionsApplied: count };
  }
}
