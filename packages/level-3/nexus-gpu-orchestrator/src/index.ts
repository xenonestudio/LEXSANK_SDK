// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { redactObject } from "@lexsank/core-canonical";
import {
  GpuError,
  VramBudgetManager,
  estimatePostProcessingVramBytes,
  validatePostProcessingConfig,
  validateTlasDescriptor,
  type AccelerationStructurePort,
  type DenoiserPort,
  type PostProcessingPipelineConfig,
  type RayTracingPassConfig,
  type RayTracingPipelinePort,
  type TlasDescriptor
} from "@lexsank/core-gpu";
import type { ThermalState } from "@lexsank/core-hw-router";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";

export interface NexusRtBackendEntry {
  readonly backendId: string;
  readonly accel: AccelerationStructurePort;
  readonly pipeline: RayTracingPipelinePort;
  readonly denoiser: DenoiserPort;
}

export interface NexusGpuFrameRequest {
  readonly frameId: string;
  readonly tlas: TlasDescriptor;
  readonly rtConfig: RayTracingPassConfig;
  readonly postProcess: PostProcessingPipelineConfig;
  readonly thermalState: ThermalState;
}

export interface NexusGpuFrameOutcome {
  readonly frameId: string;
  readonly backendUsed: string;
  readonly effectiveRtConfig: RayTracingPassConfig;
  readonly reservedVramBytes: number;
  readonly denoisedFrameHandle: string;
  readonly hlcTimestamp: string;
  readonly telemetry: Readonly<Record<string, unknown>>;
}

function adaptRtConfigForThermal(
  config: RayTracingPassConfig,
  thermalState: ThermalState
): RayTracingPassConfig {
  if (thermalState === "emergency" || thermalState === "throttled") {
    return {
      ...config,
      maxBounces: Math.min(1, config.maxBounces),
      samplesPerPixel: 1,
      enableDenoising: true
    };
  }
  if (thermalState === "elevated") {
    return {
      ...config,
      maxBounces: Math.min(2, config.maxBounces),
      samplesPerPixel: Math.max(1, Math.min(2, config.samplesPerPixel))
    };
  }
  return config;
}

export class NexusGpuOrchestrator {
  public constructor(
    private readonly vram: VramBudgetManager,
    private readonly backends: readonly NexusRtBackendEntry[],
    private readonly hlc: BoundedHlcClock
  ) {}

  public async renderFrame(
    req: NexusGpuFrameRequest,
    ctx: ExecutionContext
  ): Promise<Result<NexusGpuFrameOutcome, GpuError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }

    const tlasValid = validateTlasDescriptor(req.tlas);
    if (!tlasValid.ok) return tlasValid;
    const ppValid = validatePostProcessingConfig(req.postProcess);
    if (!ppValid.ok) return ppValid;

    if (this.backends.length === 0) {
      return err(new GpuError("GPU_RT_UNSUPPORTED", "No RT backend adapters registered in Nexus orchestrator", 503));
    }

    const requiredVramBytes = estimatePostProcessingVramBytes(req.postProcess);
    const lease = this.vram.reserve(requiredVramBytes, `nexus-frame:${req.frameId}`);
    if (!lease.ok) return lease;

    const effectiveRtConfig = adaptRtConfigForThermal(req.rtConfig, req.thermalState);
    try {
      let lastError: GpuError | undefined;
      for (const entry of this.backends) {
        const tlasHandle = await entry.accel.buildTlas(req.tlas, ctx);
        if (!tlasHandle.ok) {
          lastError = tlasHandle.error;
          continue;
        }
        const pipeHandle = await entry.pipeline.createPipeline(effectiveRtConfig, ctx);
        if (!pipeHandle.ok) {
          lastError = pipeHandle.error;
          continue;
        }
        const sbtHandle = await entry.pipeline.buildShaderBindingTable(pipeHandle.value, ctx);
        if (!sbtHandle.ok) {
          lastError = sbtHandle.error;
          continue;
        }
        const traced = await entry.pipeline.traceRays(pipeHandle.value, sbtHandle.value, tlasHandle.value, ctx);
        if (!traced.ok) {
          lastError = traced.error;
          continue;
        }
        const denoised = await entry.denoiser.denoiseFrame(req.frameId, ctx);
        if (!denoised.ok) {
          lastError = denoised.error;
          continue;
        }

        const hlcTimestamp = formatHlcStamp(this.hlc.now());
        const telemetry = redactObject({
          frameId: req.frameId,
          backendUsed: entry.backendId,
          thermalState: req.thermalState,
          maxBounces: effectiveRtConfig.maxBounces,
          samplesPerPixel: effectiveRtConfig.samplesPerPixel,
          reservedVramBytes: requiredVramBytes
        }) as Readonly<Record<string, unknown>>;

        return ok({
          frameId: req.frameId,
          backendUsed: entry.backendId,
          effectiveRtConfig,
          reservedVramBytes: requiredVramBytes,
          denoisedFrameHandle: denoised.value,
          hlcTimestamp,
          telemetry
        });
      }
      return err(lastError ?? new GpuError("GPU_RT_UNSUPPORTED", "All RT backends failed", 503));
    } finally {
      lease.value.release();
    }
  }
}
