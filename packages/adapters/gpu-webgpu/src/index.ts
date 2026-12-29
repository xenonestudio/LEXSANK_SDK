// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import {
  GpuComputeScheduler,
  GpuError,
  VramBudgetManager,
  type CpuFallbackPort,
  type GpuBackendPort,
  type GpuComputeTask
} from "@lexsank/core-gpu";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface WebGpuNavigatorLike {
  readonly gpu?: {
    requestAdapter(): Promise<{ readonly limits?: { readonly maxBufferSize?: number } } | null>;
  };
}

export function isWebGpuAvailable(nav?: WebGpuNavigatorLike): boolean {
  const target = nav ?? (globalThis as unknown as { readonly navigator?: WebGpuNavigatorLike }).navigator;
  return Boolean(target?.gpu && typeof target.gpu.requestAdapter === "function");
}

export interface WebGpuKernelRunner<TInput, TOutput> {
  runOnGpu(task: GpuComputeTask<TInput, TOutput>, ctx: ExecutionContext): Promise<TOutput>;
}

export class WebGpuBackendAdapter<TInput, TOutput> implements GpuBackendPort<TInput, TOutput> {
  public readonly backend = "webgpu" as const;
  private readonly runner?: WebGpuKernelRunner<TInput, TOutput>;
  private readonly navigatorRef?: WebGpuNavigatorLike;

  public constructor(options: {
    readonly runner?: WebGpuKernelRunner<TInput, TOutput>;
    readonly navigatorRef?: WebGpuNavigatorLike;
  } = {}) {
    if (options.runner) this.runner = options.runner;
    if (options.navigatorRef) this.navigatorRef = options.navigatorRef;
  }

  public async execute(
    task: GpuComputeTask<TInput, TOutput>,
    ctx: ExecutionContext
  ): Promise<Result<TOutput, GpuError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }
    if (!this.runner || !isWebGpuAvailable(this.navigatorRef)) {
      return err(new GpuError("GPU_DISPATCH_FAILED", "WebGPU backend unavailable in current runtime", 503));
    }
    try {
      const output = await this.runner.runOnGpu(task, ctx);
      return ok(output);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "WebGPU execution failed";
      return err(new GpuError("GPU_DISPATCH_FAILED", msg, 500, { taskId: task.taskId }));
    }
  }
}

export class DefaultCpuFallbackAdapter<TInput, TOutput> implements CpuFallbackPort<TInput, TOutput> {
  public constructor(
    private readonly cpuFn: (task: GpuComputeTask<TInput, TOutput>, ctx: ExecutionContext) => Promise<TOutput> | TOutput
  ) {}

  public async executeOnCpu(
    task: GpuComputeTask<TInput, TOutput>,
    ctx: ExecutionContext
  ): Promise<Result<TOutput, GpuError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new GpuError(ctx.signal?.aborted ? "GPU_ABORTED" : "GPU_DISPATCH_FAILED", active.error.message, active.error.statusCode));
    }
    try {
      const out = await this.cpuFn(task, ctx);
      return ok(out);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "CPU fallback execution failed";
      return err(new GpuError("GPU_DISPATCH_FAILED", msg, 500, { taskId: task.taskId }));
    }
  }
}

export function createAdaptiveGpuScheduler<TInput, TOutput>(options: {
  readonly maxVramBytes: number;
  readonly reserveSafetyBytes?: number;
  readonly clock?: ClockProvider;
  readonly navigatorRef?: WebGpuNavigatorLike;
  readonly gpuRunner?: WebGpuKernelRunner<TInput, TOutput>;
  readonly cpuFn: (task: GpuComputeTask<TInput, TOutput>, ctx: ExecutionContext) => Promise<TOutput> | TOutput;
}): GpuComputeScheduler<TInput, TOutput> {
  const vram = new VramBudgetManager(
    options.maxVramBytes,
    options.reserveSafetyBytes ?? 0,
    options.clock ?? new SystemClock()
  );
  const gpuOpts: {
    runner?: WebGpuKernelRunner<TInput, TOutput>;
    navigatorRef?: WebGpuNavigatorLike;
  } = {};
  if (options.gpuRunner) gpuOpts.runner = options.gpuRunner;
  if (options.navigatorRef) gpuOpts.navigatorRef = options.navigatorRef;

  return new GpuComputeScheduler({
    vram,
    gpu: new WebGpuBackendAdapter(gpuOpts),
    cpuFallback: new DefaultCpuFallbackAdapter(options.cpuFn)
  });
}
