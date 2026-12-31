// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { compareLex } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createVlmError, type VlmError } from "./errors.js";
import type { NormalizedBBox, PixelBBox, VlmDetection } from "./types.js";

function isUnitCoord(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 1;
}

export function validateNormalizedBBox(bbox: NormalizedBBox): Result<NormalizedBBox, VlmError> {
  if (!isUnitCoord(bbox.xMin) || !isUnitCoord(bbox.yMin) || !isUnitCoord(bbox.xMax) || !isUnitCoord(bbox.yMax)) {
    return err(createVlmError("VLM_INVALID_BBOX", "Bounding box coordinates must be finite numbers in [0, 1]."));
  }
  if (bbox.xMin > bbox.xMax || bbox.yMin > bbox.yMax) {
    return err(createVlmError("VLM_INVALID_BBOX", "Bounding box must satisfy xMin <= xMax and yMin <= yMax."));
  }
  return ok(bbox);
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function toPixelBBox(bbox: NormalizedBBox, imageWidth: number, imageHeight: number): PixelBBox {
  return {
    xMin: clampInt(bbox.xMin * imageWidth, 0, imageWidth),
    yMin: clampInt(bbox.yMin * imageHeight, 0, imageHeight),
    xMax: clampInt(bbox.xMax * imageWidth, 0, imageWidth),
    yMax: clampInt(bbox.yMax * imageHeight, 0, imageHeight),
    imageWidth,
    imageHeight
  };
}

export function fromPixelBBox(pixel: PixelBBox): Result<NormalizedBBox, VlmError> {
  if (
    !Number.isFinite(pixel.imageWidth) ||
    !Number.isFinite(pixel.imageHeight) ||
    pixel.imageWidth <= 0 ||
    pixel.imageHeight <= 0
  ) {
    return err(createVlmError("VLM_INVALID_BBOX", "PixelBBox image dimensions must be positive finite numbers."));
  }
  return validateNormalizedBBox({
    xMin: pixel.xMin / pixel.imageWidth,
    yMin: pixel.yMin / pixel.imageHeight,
    xMax: pixel.xMax / pixel.imageWidth,
    yMax: pixel.yMax / pixel.imageHeight
  });
}

export function computeIoU(a: NormalizedBBox, b: NormalizedBBox): number {
  const ixMin = Math.max(a.xMin, b.xMin);
  const iyMin = Math.max(a.yMin, b.yMin);
  const ixMax = Math.min(a.xMax, b.xMax);
  const iyMax = Math.min(a.yMax, b.yMax);

  const iw = Math.max(0, ixMax - ixMin);
  const ih = Math.max(0, iyMax - iyMin);
  const inter = iw * ih;
  if (inter === 0) return 0;

  const areaA = Math.max(0, a.xMax - a.xMin) * Math.max(0, a.yMax - a.yMin);
  const areaB = Math.max(0, b.xMax - b.xMin) * Math.max(0, b.yMax - b.yMin);
  const union = areaA + areaB - inter;
  return union <= 0 ? 0 : inter / union;
}

export function applyNms(
  detections: readonly VlmDetection[],
  iouThreshold: number,
  maxDetections = 100
): readonly VlmDetection[] {
  const sorted = [...detections].sort((a, b) => {
    const ca = a.confidence ?? 0;
    const cb = b.confidence ?? 0;
    if (cb !== ca) return cb - ca;
    return compareLex(a.detectionId, b.detectionId);
  });

  const kept: VlmDetection[] = [];
  for (const det of sorted) {
    if (kept.length >= maxDetections) break;
    const suppressed = kept.some(
      (k) => k.imageId === det.imageId && k.label === det.label && computeIoU(k.bbox, det.bbox) >= iouThreshold
    );
    if (!suppressed) kept.push(det);
  }
  return kept;
}
