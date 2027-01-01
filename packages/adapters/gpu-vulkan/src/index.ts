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

export interface VulkanRtCapabilities {
  readonly accelerationStructure: boolean;
  readonly rayTracingPipeline: boolean;
  readonly rayQuery: boolean;
}

export interface VulkanRtBridge {
  getCapabilities(): VulkanRtCapabilities;
  queryMemory(blas: BlasDescriptor): Promise<BvhMemoryRequirements>;
  buildBlas(blas: BlasDescriptor): Promise<string>;
  buildTlas(tlas: TlasDescriptor): Promise<string>;
  refit(handle: string): Promise<void>;
  compact(handle: string): Promise<number>;
  createPipeline(config: RayTracingPassConfig): Promise<string>;
  buildSbt(pipelineHandle: string): Promise<string>;
  traceRays(pipelineHandle: string, sbtHandle: string, tlasHandle: string): Promise<void>;
  denoise(frameHandle: string): Promise<string>;
}

export class VulkanRayTracingAdapter
  implements AccelerationStructurePort, RayTracingPipelinePort, DenoiserPort
{
  public readonly backend = "vulkan" as const;

  public constructor(private readonly bridge?: VulkanRtBridge) {}

  private ensureRtSupported(ctx: ExecutionContext, requirePipeline = false): Result<VulkanRtBridge, GpuError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }
    if (!this.bridge) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "Vulkan RT bridge not configured", 503));
    }
    const caps = this.bridge.getCapabilities();
    if (!caps.accelerationStructure) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "VK_KHR_acceleration_structure unavailable", 503));
    }
    if (requirePipeline && !caps.rayTracingPipeline && !caps.rayQuery) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "VK_KHR_ray_tracing_pipeline / ray_query unavailable", 503));
    }
    return ok(this.bridge);
  }

  public async queryMemoryRequirements(
    blas: BlasDescriptor,
    ctx: ExecutionContext
  ): Promise<Result<BvhMemoryRequirements, GpuError>> {
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.queryMemory(blas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Vulkan memory query failed", 500));
    }
  }

  public async buildBlas(blas: BlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildBlas(blas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Vulkan BLAS build failed", 500));
    }
  }

  public async buildTlas(tlas: TlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const valid = validateTlasDescriptor(tlas);
    if (!valid.ok) return valid;
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildTlas(tlas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Vulkan TLAS build failed", 500));
    }
  }

  public async refit(handle: string, ctx: ExecutionContext): Promise<Result<void, GpuError>> {
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      await ready.value.refit(handle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Vulkan refit failed", 500));
    }
  }

  public async compact(handle: string, ctx: ExecutionContext): Promise<Result<number, GpuError>> {
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.compact(handle));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "Vulkan compact failed", 500));
    }
  }

  public async createPipeline(config: RayTracingPassConfig, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureRtSupported(ctx, true);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.createPipeline(config));
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "Vulkan RT pipeline failed", 500));
    }
  }

  public async buildShaderBindingTable(pipelineHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureRtSupported(ctx, true);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildSbt(pipelineHandle));
    } catch (cause) {
      return err(new GpuError("GPU_SBT_INVALID", cause instanceof Error ? cause.message : "Vulkan SBT build failed", 500));
    }
  }

  public async traceRays(
    pipelineHandle: string,
    sbtHandle: string,
    tlasHandle: string,
    ctx: ExecutionContext
  ): Promise<Result<void, GpuError>> {
    const ready = this.ensureRtSupported(ctx, true);
    if (!ready.ok) return ready;
    try {
      await ready.value.traceRays(pipelineHandle, sbtHandle, tlasHandle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "Vulkan traceRays failed", 500));
    }
  }

  public async denoiseFrame(frameHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureRtSupported(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.denoise(frameHandle));
    } catch (cause) {
      return err(new GpuError("GPU_DENOISER_FAILED", cause instanceof Error ? cause.message : "Vulkan denoiser failed", 500));
    }
  }
}
