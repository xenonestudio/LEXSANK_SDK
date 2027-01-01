// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { GpuError } from "./index.js";

export type BlasBuildPreference = "FAST_TRACE" | "FAST_BUILD";
export type BvhBuildStrategy = "SAH" | "HLBVH" | "LBVH";

export interface BlasDescriptor {
  readonly blasId: string;
  readonly geometryDigestHex: string;
  readonly triangleCount: number;
  readonly vertexStrideBytes: number;
  readonly opaque: boolean;
  readonly allowUpdate: boolean;
  readonly preference: BlasBuildPreference;
  readonly strategy: BvhBuildStrategy;
}

export interface TlasInstanceDescriptor {
  readonly instanceId: number;
  readonly blasId: string;
  readonly transform3x4: readonly number[];
  readonly visibilityMask: number;
  readonly sbtOffset: number;
}

export interface TlasDescriptor {
  readonly tlasId: string;
  readonly strategy: BvhBuildStrategy;
  readonly instances: readonly TlasInstanceDescriptor[];
}

export interface BvhMemoryRequirements {
  readonly resultBytes: number;
  readonly buildScratchBytes: number;
  readonly updateScratchBytes: number;
}

export interface RayTracingPassConfig {
  readonly maxBounces: number;
  readonly samplesPerPixel: number;
  readonly inlineRayQuery: boolean;
  readonly enableDenoising: boolean;
}

export function shouldRebuildBvh(
  previousSurfaceArea: number,
  currentSurfaceArea: number,
  rebuildThresholdRatio = 0.25
): boolean {
  if (!Number.isFinite(previousSurfaceArea) || previousSurfaceArea <= 0) return true;
  if (!Number.isFinite(currentSurfaceArea) || currentSurfaceArea <= 0) return true;
  const growth = (currentSurfaceArea - previousSurfaceArea) / previousSurfaceArea;
  return growth > rebuildThresholdRatio;
}

export function validateTlasDescriptor(tlas: TlasDescriptor): Result<void, GpuError> {
  if (tlas.tlasId.trim().length === 0) {
    return err(new GpuError("GPU_BVH_BUILD_FAILED", "TLAS id cannot be empty", 400));
  }
  for (const inst of tlas.instances) {
    if (inst.transform3x4.length !== 12) {
      return err(
        new GpuError("GPU_BVH_BUILD_FAILED", `Instance ${inst.instanceId} transform3x4 must have 12 elements`, 400)
      );
    }
    if (inst.sbtOffset < 0 || !Number.isInteger(inst.sbtOffset)) {
      return err(new GpuError("GPU_SBT_INVALID", `Instance ${inst.instanceId} has invalid sbtOffset`, 400));
    }
  }
  return ok(undefined);
}

export interface AccelerationStructurePort {
  queryMemoryRequirements(
    blas: BlasDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<BvhMemoryRequirements, GpuError>>;
  buildBlas(blas: BlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>>;
  buildTlas(tlas: TlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>>;
  refit(handle: string, ctx: ExecutionContext): Promise<Result<void, GpuError>>;
  compact(handle: string, ctx: ExecutionContext): Promise<Result<number, GpuError>>;
}

export interface RayTracingPipelinePort {
  createPipeline(config: RayTracingPassConfig, ctx: ExecutionContext): Promise<Result<string, GpuError>>;
  buildShaderBindingTable(pipelineHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>>;
  traceRays(pipelineHandle: string, sbtHandle: string, tlasHandle: string, ctx: ExecutionContext): Promise<Result<void, GpuError>>;
}

export interface DenoiserPort {
  denoiseFrame(frameHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>>;
}
