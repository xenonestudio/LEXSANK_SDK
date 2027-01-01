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

export interface CudaOptixBridge {
  isOptixAvailable(): boolean;
  queryMemory(blas: BlasDescriptor): Promise<BvhMemoryRequirements>;
  buildGas(blas: BlasDescriptor): Promise<string>;
  buildIas(tlas: TlasDescriptor): Promise<string>;
  refit(handle: string): Promise<void>;
  compact(handle: string): Promise<number>;
  createOptixPipeline(config: RayTracingPassConfig): Promise<string>;
  buildSbt(pipelineHandle: string): Promise<string>;
  optixLaunch(pipelineHandle: string, sbtHandle: string, tlasHandle: string): Promise<void>;
  optixDenoise(frameHandle: string): Promise<string>;
}

export class CudaOptixRayTracingAdapter
  implements AccelerationStructurePort, RayTracingPipelinePort, DenoiserPort
{
  public readonly backend = "cuda" as const;

  public constructor(private readonly bridge?: CudaOptixBridge) {}

  private ensureReady(ctx: ExecutionContext): Result<CudaOptixBridge, GpuError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }
    if (!this.bridge || !this.bridge.isOptixAvailable()) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "CUDA/OptiX bridge unavailable", 503));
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
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "OptiX memory query failed", 500));
    }
  }

  public async buildBlas(blas: BlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildGas(blas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "OptiX GAS build failed", 500));
    }
  }

  public async buildTlas(tlas: TlasDescriptor, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const valid = validateTlasDescriptor(tlas);
    if (!valid.ok) return valid;
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildIas(tlas));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "OptiX IAS build failed", 500));
    }
  }

  public async refit(handle: string, ctx: ExecutionContext): Promise<Result<void, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      await ready.value.refit(handle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "OptiX refit failed", 500));
    }
  }

  public async compact(handle: string, ctx: ExecutionContext): Promise<Result<number, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.compact(handle));
    } catch (cause) {
      return err(new GpuError("GPU_BVH_BUILD_FAILED", cause instanceof Error ? cause.message : "OptiX compact failed", 500));
    }
  }

  public async createPipeline(config: RayTracingPassConfig, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.createOptixPipeline(config));
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "OptiX pipeline failed", 500));
    }
  }

  public async buildShaderBindingTable(pipelineHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.buildSbt(pipelineHandle));
    } catch (cause) {
      return err(new GpuError("GPU_SBT_INVALID", cause instanceof Error ? cause.message : "OptiX SBT build failed", 500));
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
      await ready.value.optixLaunch(pipelineHandle, sbtHandle, tlasHandle);
      return ok(undefined);
    } catch (cause) {
      return err(new GpuError("GPU_DISPATCH_FAILED", cause instanceof Error ? cause.message : "OptiX launch failed", 500));
    }
  }

  public async denoiseFrame(frameHandle: string, ctx: ExecutionContext): Promise<Result<string, GpuError>> {
    const ready = this.ensureReady(ctx);
    if (!ready.ok) return ready;
    try {
      return ok(await ready.value.optixDenoise(frameHandle));
    } catch (cause) {
      return err(new GpuError("GPU_DENOISER_FAILED", cause instanceof Error ? cause.message : "OptiX denoiser failed", 500));
    }
  }
}
