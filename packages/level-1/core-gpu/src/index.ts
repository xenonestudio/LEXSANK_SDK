// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export type GpuBackendKind = "webgpu" | "cuda" | "metal" | "vulkan" | "cpu-fallback";

export type GpuErrorCode =
  | "GPU_VRAM_EXHAUSTED"
  | "GPU_ABORTED"
  | "GPU_INVALID_BYTES"
  | "GPU_DISPATCH_FAILED"
  | "GPU_RT_UNSUPPORTED"
  | "GPU_BVH_BUILD_FAILED"
  | "GPU_SBT_INVALID"
  | "GPU_DENOISER_FAILED";

export class GpuError extends KernelError {
  public constructor(
    code: GpuErrorCode,
    message: string,
    statusCode = 503,
    details?: Record<string, unknown>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
  }
}

export interface VramReservation {
  readonly id: string;
  readonly bytes: number;
  readonly label: string;
  readonly createdAtIso: string;
  release(): void;
}

export class VramBudgetManager {
  private usedBytes = 0;
  private nextId = 1;
  private readonly reservations = new Map<string, number>();
  private readonly clock: ClockProvider;

  public constructor(
    public readonly maxVramBytes: number,
    public readonly reserveSafetyBytes = 0,
    clock: ClockProvider = new SystemClock()
  ) {
    this.clock = clock;
  }

  public get allocatedBytes(): number {
    return this.usedBytes;
  }

  public get availableBytes(): number {
    return Math.max(0, this.maxVramBytes - this.reserveSafetyBytes - this.usedBytes);
  }

  public reserve(bytes: number, label: string): Result<VramReservation, GpuError> {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return err(new GpuError("GPU_INVALID_BYTES", "VRAM reservation bytes must be > 0", 400));
    }
    const req = Math.ceil(bytes);
    if (req > this.availableBytes) {
      return err(
        new GpuError("GPU_VRAM_EXHAUSTED", `Requested ${req} bytes exceeds available VRAM (${this.availableBytes})`, 429, {
          label,
          requestedBytes: req,
          availableBytes: this.availableBytes
        })
      );
    }
    const id = `vram-${this.nextId++}`;
    this.usedBytes += req;
    this.reservations.set(id, req);

    let released = false;
    return ok({
      id,
      bytes: req,
      label,
      createdAtIso: this.clock.nowIso(),
      release: (): void => {
        if (released) return;
        released = true;
        const tracked = this.reservations.get(id) ?? 0;
        this.reservations.delete(id);
        this.usedBytes = Math.max(0, this.usedBytes - tracked);
      }
    });
  }
}

export interface GpuComputeTask<TInput, _TOutput = unknown> {
  readonly taskId: string;
  readonly requiredVramBytes: number;
  readonly input: TInput;
}

export interface GpuBackendPort<TInput, TOutput> {
  readonly backend: GpuBackendKind;
  execute(task: GpuComputeTask<TInput, TOutput>, ctx: ExecutionContext): Promise<Result<TOutput, GpuError>>;
}

export interface CpuFallbackPort<TInput, TOutput> {
  executeOnCpu(task: GpuComputeTask<TInput, TOutput>, ctx: ExecutionContext): Promise<Result<TOutput, GpuError>>;
}

export interface GpuDispatchOutcome<TOutput> {
  readonly backendUsed: GpuBackendKind;
  readonly fellBackToCpu: boolean;
  readonly output: TOutput;
}

export class GpuComputeScheduler<TInput, TOutput> {
  private readonly vram: VramBudgetManager;
  private readonly gpu?: GpuBackendPort<TInput, TOutput>;
  private readonly cpuFallback: CpuFallbackPort<TInput, TOutput>;

  public constructor(options: {
    readonly vram: VramBudgetManager;
    readonly gpu?: GpuBackendPort<TInput, TOutput>;
    readonly cpuFallback: CpuFallbackPort<TInput, TOutput>;
  }) {
    this.vram = options.vram;
    if (options.gpu) this.gpu = options.gpu;
    this.cpuFallback = options.cpuFallback;
  }

  public async dispatch(
    task: GpuComputeTask<TInput, TOutput>,
    ctx: ExecutionContext
  ): Promise<Result<GpuDispatchOutcome<TOutput>, GpuError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }

    if (this.gpu) {
      const lease = this.vram.reserve(task.requiredVramBytes, task.taskId);
      if (lease.ok) {
        try {
          const gpuRes = await this.gpu.execute(task, ctx);
          if (gpuRes.ok) {
            return ok({ backendUsed: this.gpu.backend, fellBackToCpu: false, output: gpuRes.value });
          }
        } finally {
          lease.value.release();
        }
      }
    }

    const cpuRes = await this.cpuFallback.executeOnCpu(task, ctx);
    if (!cpuRes.ok) return cpuRes;
    return ok({ backendUsed: "cpu-fallback", fellBackToCpu: true, output: cpuRes.value });
  }
}

export * from "./raytracing.js";
export * from "./post-processing.js";
export * from "./scheduler.js";
