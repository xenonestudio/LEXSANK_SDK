// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createSlmError, type SlmError } from "@lexsank/core-slm";

export interface GgufHeaderInfo {
  readonly magic: "GGUF";
  readonly version: 2 | 3;
  readonly tensorCount: bigint;
  readonly metadataKvCount: bigint;
}

export interface GgufHeaderBounds {
  readonly maxTensorCount?: bigint;
  readonly maxMetadataKvCount?: bigint;
}

const DEFAULT_MAX_TENSOR_COUNT = 100_000n;
const DEFAULT_MAX_KV_COUNT = 100_000n;

/**
 * Strictly parses and bounds-checks the first 24 bytes of a GGUF v2/v3 file header.
 * Prevents crafted-file OOM before allocating tensor metadata tables.
 */
export function parseGgufHeader(
  bytes: Uint8Array,
  bounds?: GgufHeaderBounds
): Result<GgufHeaderInfo, SlmError> {
  if (bytes.byteLength < 24) {
    return err(createSlmError("SLM_INVALID_SCHEMA", "GGUF header truncated (< 24 bytes)."));
  }
  if (bytes[0] !== 0x47 || bytes[1] !== 0x47 || bytes[2] !== 0x55 || bytes[3] !== 0x46) {
    return err(createSlmError("SLM_INVALID_SCHEMA", "Invalid GGUF magic bytes."));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(4, true);
  if (version !== 2 && version !== 3) {
    return err(createSlmError("SLM_UNSUPPORTED_SCHEMA_VERSION", `Unsupported GGUF version: ${version}.`));
  }
  const tensorCount = view.getBigUint64(8, true);
  const metadataKvCount = view.getBigUint64(16, true);
  const maxTensors = bounds?.maxTensorCount ?? DEFAULT_MAX_TENSOR_COUNT;
  const maxKv = bounds?.maxMetadataKvCount ?? DEFAULT_MAX_KV_COUNT;

  if (tensorCount > maxTensors || metadataKvCount > maxKv) {
    return err(createSlmError("SLM_LIMIT_EXCEEDED", "GGUF header counts exceed safety bounds."));
  }
  return ok({ magic: "GGUF", version, tensorCount, metadataKvCount });
}

export type KvCacheQuant = "f16" | "q8_0" | "q4_0";

const KV_BYTES_PER_ELEM: Readonly<Record<KvCacheQuant, number>> = {
  f16: 2.0,
  q8_0: 1.0625,
  q4_0: 0.5625
};

export interface KvCacheEstimateInput {
  readonly layers: number;
  readonly kvHeads: number;
  readonly headDim: number;
  readonly contextLength: number;
  readonly kvQuant: KvCacheQuant;
  readonly slidingWindowSize?: number;
  readonly localLayerRatio?: number;
}

/**
 * Estimates KV-cache footprint: 2 * L * H_kv * D * S * B_kv
 * Supports sliding-window reduction for architectures like Gemma 3.
 */
export function estimateKvCacheBytes(input: KvCacheEstimateInput): number {
  const bKv = KV_BYTES_PER_ELEM[input.kvQuant];
  const basePerLayer = 2 * input.kvHeads * input.headDim * bKv;
  if (input.slidingWindowSize !== undefined && input.localLayerRatio !== undefined) {
    const localLayers = Math.round(input.layers * Math.min(1, Math.max(0, input.localLayerRatio)));
    const globalLayers = Math.max(0, input.layers - localLayers);
    const localCtx = Math.min(input.contextLength, input.slidingWindowSize);
    return Math.ceil(basePerLayer * (globalLayers * input.contextLength + localLayers * localCtx));
  }
  return Math.ceil(basePerLayer * input.layers * input.contextLength);
}
