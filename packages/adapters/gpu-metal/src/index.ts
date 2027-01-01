// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import {
  GpuError,
  validateTlasDescriptor,
  type AccelerationStructurePort,
  type BlasDescriptor,
  type BvhMemoryRequirements,
  type DenoiserPort,
  type RayTracingPassConfig,
  type RayTracingPipelinePort,
  type TlasDescriptor
} from "@lexsank/core-gpu";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export interface MetalRtCapabilities {
  readonly supportsRaytracing: boolean;
  readonly unifiedMemory: boolean;
  readonly isThermalThrottled: boolean;
}

export interface MetalRtBridge {
  getCapabilities(): MetalRtCapabilities;
  queryMemory(blas: BlasDescriptor): Promise<BvhMemoryRequirements>;
  buildPrimitiveAs(blas: BlasDescriptor): Promise<string>;
  buildInstanceAs(tlas: TlasDescriptor): Promise<string>;
  refit(handle: string): Promise<void>;
  compact(handle: string): Promise<number>;
  createIntersectorPipeline(config: RayTracingPassConfig): Promise<string>;
  buildIntersectionTable(pipelineHandle: string): Promise<string>;
  dispatchIntersector(pipelineHandle: string, tableHandle: string, tlasHandle: string): Promise<void>;
  denoise(frameHandle: string): Promise<string>;
}

export class MetalRayTracingAdapter
  implements AccelerationStructurePort, RayTracingPipelinePort, DenoiserPort
{
  public readonly backend = "metal" as const;

  public constructor(private readonly bridge?: MetalRtBridge) {}

  private ensureReady(ctx: ExecutionContext): Result<MetalRtBridge, GpuError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }
    if (!this.bridge) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "Metal RT bridge not configured", 503));
    }
    if (!this.bridge.getCapabilities().supportsRaytracing) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "Metal raytracing unavailable on current GPU", 503));
    }
    return ok(this.bridge);
  }

  public async queryMemoryRequirements(
    blas: BlasDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<BvhMemoryRequirements, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.queryMemory(blas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Metal AS query failed", 500));
    }
  }

  public async buildBlas(blas: BlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildPrimitiveAs(blas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Metal primitive AS build failed", 500));
    }
  }

  public async buildTlas(tlas: TlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const valid = validateTlasDescriptor(tlas);
    if (!valid.ok) return valid;
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildInstanceAs(tlas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Metal instance AS build failed", 500));
    }
  }

  public async refit(handle: string, ctx: ExecutionContext): Promise<Result<void, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      await ready.value.refit(handle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Metal AS refit failed", 500));
    }
  }

  public async compact(handle: string, ctx: ExecutionContext): Promise<Result<number, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.compact(handle));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Metal AS compact failed", 500));
    }
  }

  public async createPipeline(config: RayTracingPassConfig, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    const effectiveConfig: RayTracingPassConfig = ready.value.getCapabilities().isThermalThrottled
      ? { ...config, maxBounces: Math.min(1, config.maxBounces), samplesPerPixel: 1 }
      : config;
    try {
      return ok(await ready.value.createIntersectorPipeline(effectiveConfig));
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "Metal intersector pipeline failed", 500));
    }
  }

  public async buildShaderBindingTable(pipelineHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildIntersectionTable(pipelineHandle));
    } catch (cause) {
      return err(new GpuError("GPU_SBT_INVALID", cause instanceof Error ? cause.message : "Metal intersection table failed", 500));
    }
  }

  public async traceRays(
    pipelineHandle: string,
    sbtHandle: string,
    tlasHandle: string,
    ctx: ExecutionContext
  ): Promise<Result<void, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      await ready.value.dispatchIntersector(pipelineHandle, sbtHandle, tlasHandle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "Metal dispatchIntersector failed", 500));
    }
  }

  public async denoiseFrame(frameHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.denoise(frameHandle));
    } catch (cause) {
      return err(new GpuError("GPU_DENOISER_FAILED", cause instanceof Error ? cause.message : "Metal denoiser failed", 500));
    }
  }
}
