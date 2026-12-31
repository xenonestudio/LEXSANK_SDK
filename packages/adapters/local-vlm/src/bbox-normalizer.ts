// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, type Result } from "@lexsank/core-kernel";
import { createVlmError, validateNormalizedBBox, type NormalizedBBox, type VlmError } from "@lexsank/core-vlm";

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Normalizes a bounding box back to unpadded [0, 1] image space,
 * inverting optional letterbox padding [top, right, bottom, left] in [0, 1].
 */
export function normalizeBBox(
  raw: NormalizedBBox,
  letterboxPad?: readonly [number, number, number, number]
): Result<NormalizedBBox, VlmError> {
  if (!Number.isFinite(raw.xMin) || !Number.isFinite(raw.yMin) || !Number.isFinite(raw.xMax) || !Number.isFinite(raw.yMax)) {
    return err(createVlmError("VLM_INVALID_BBOX", "Bounding box contains non-finite values."));
  }
  let { xMin, yMin, xMax, yMax } = raw;
  if (letterboxPad) {
    const [top, right, bottom, left] = letterboxPad;
    const innerW = 1 - left - right;
    const innerH = 1 - top - bottom;
    if (innerW <= 0 || innerH <= 0) {
      return err(createVlmError("VLM_INVALID_BBOX", "Invalid letterbox padding."));
    }
    xMin = (xMin - left) / innerW;
    xMax = (xMax - left) / innerW;
    yMin = (yMin - top) / innerH;
    yMax = (yMax - top) / innerH;
  }
  return validateNormalizedBBox({
    xMin: clamp01(xMin),
    yMin: clamp01(yMin),
    xMax: clamp01(xMax),
    yMax: clamp01(yMax)
  });
}

/**
 * Parses Florence-2 quantized coordinate tags (<loc_0>..<loc_999>) into a canonical NormalizedBBox.
 */
export function parseFlorence2LocBBox(token: string): Result<NormalizedBBox, VlmError> {
  const matches = [...token.matchAll(/<loc_(\d{1,3})>/g)];
  if (matches.length !== 4) {
    return err(createVlmError("VLM_INVALID_BBOX", "Expected exactly 4 <loc_N> tokens."));
  }
  const nums = matches.map((m) => Number.parseInt(m[1] ?? "0", 10) / 999);
  const xMin = nums[0] ?? 0;
  const yMin = nums[1] ?? 0;
  const xMax = nums[2] ?? 0;
  const yMax = nums[3] ?? 0;
  return validateNormalizedBBox({
    xMin: clamp01(xMin),
    yMin: clamp01(yMin),
    xMax: clamp01(xMax),
    yMax: clamp01(yMax)
  });
}
