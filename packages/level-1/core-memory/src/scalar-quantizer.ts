// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { MemoryError } from "./hnsw-types.js";

export interface QuantizedVectorSQ8 {
  readonly dimensions: number;
  readonly minVal: number;
  readonly maxVal: number;
  readonly codes: Uint8Array;
}

/**
 * Cuantizacion escalar afin de 8 bits (SQ8): reduce Float32Array (4 bytes/dim)
 * a Uint8Array (1 byte/dim) manteniendo error acotado por rango [minVal, maxVal].
 */
export function quantizeSQ8(vector: Float32Array): Result<QuantizedVectorSQ8, MemoryError> {
  if (vector.length === 0) {
    return err(new MemoryError("ERR_MEMORY_BOUNDARY_VIOLATION", "Vector vacio para SQ8.", 400));
  }
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < vector.length; i++) {
    const v = vector[i]!;
    if (!Number.isFinite(v)) {
      return err(new MemoryError("ERR_VECTOR_POISONING", "Valor no finito en SQ8.", 400));
    }
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  const range = maxVal - minVal;
  const codes = new Uint8Array(vector.length);
  if (range === 0) {
    return ok({ dimensions: vector.length, minVal, maxVal, codes });
  }
  const scale = 255 / range;
  for (let i = 0; i < vector.length; i++) {
    codes[i] = Math.max(0, Math.min(255, Math.round((vector[i]! - minVal) * scale)));
  }
  return ok({ dimensions: vector.length, minVal, maxVal, codes });
}

export function dequantizeSQ8(quantized: QuantizedVectorSQ8): Float32Array {
  const out = new Float32Array(quantized.dimensions);
  const range = quantized.maxVal - quantized.minVal;
  if (range === 0) {
    out.fill(quantized.minVal);
    return out;
  }
  const invScale = range / 255;
  for (let i = 0; i < quantized.dimensions; i++) {
    out[i] = quantized.minVal + (quantized.codes[i] ?? 0) * invScale;
  }
  return out;
}
