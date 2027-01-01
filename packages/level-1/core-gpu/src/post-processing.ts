// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { GpuError } from "./index.js";

export type ToneMappingOperator = "aces_filmic" | "agx" | "reinhard" | "neutral";

export type PostProcessingPassKind =
  | "auto_exposure"
  | "bloom"
  | "motion_blur"
  | "depth_of_field"
  | "tone_mapping"
  | "color_grading";

export interface PostProcessingPipelineConfig {
  readonly width: number;
  readonly height: number;
  readonly hdrBytesPerPixel: number;
  readonly toneMapping: ToneMappingOperator;
  readonly enabledPasses: readonly PostProcessingPassKind[];
  readonly maxTransientTargets: number;
}

export function validatePostProcessingConfig(config: PostProcessingPipelineConfig): Result<void, GpuError> {
  if (!Number.isInteger(config.width) || config.width <= 0 || !Number.isInteger(config.height) || config.height <= 0) {
    return err(new GpuError("GPU_INVALID_BYTES", "Post-processing dimensions must be positive integers", 400));
  }
  if (!Number.isInteger(config.hdrBytesPerPixel) || config.hdrBytesPerPixel < 4) {
    return err(new GpuError("GPU_INVALID_BYTES", "hdrBytesPerPixel must be >= 4", 400));
  }
  if (!Number.isInteger(config.maxTransientTargets) || config.maxTransientTargets < 1) {
    return err(new GpuError("GPU_INVALID_BYTES", "maxTransientTargets must be >= 1", 400));
  }
  return ok(undefined);
}

export function estimatePostProcessingVramBytes(config: PostProcessingPipelineConfig): number {
  const frameBytes = config.width * config.height * config.hdrBytesPerPixel;
  const activeTargets = Math.min(config.maxTransientTargets, Math.max(1, config.enabledPasses.length));
  return frameBytes * activeTargets;
}
