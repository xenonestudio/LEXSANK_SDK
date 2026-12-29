// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { ResilienceRuntimeError, type BackpressurePolicy } from "./types.js";

export interface BackpressureEnqueueResult<T> {
  readonly accepted: boolean;
  readonly droppedItem?: T;
  readonly pressure: number;
  readonly saturated: boolean;
}

interface ThrottleWaiter {
  readonly signal: AbortSignal | undefined;
  readonly cleanup: () => void;
  readonly resolve: (res: Result<void, ResilienceRuntimeError>) => void;
}

export class BackpressureController<T = unknown> {
  private readonly policy: BackpressurePolicy;
  private buffer: T[] = [];
  private bufferHead = 0;
  private throttleQueue: ThrottleWaiter[] = [];
  private throttleHead = 0;
  private saturated = false;

  public constructor(policy: BackpressurePolicy) {
    this.policy = policy;
  }

  public get size(): number {
    return this.buffer.length - this.bufferHead;
  }

  public get isSaturated(): boolean {
    return this.saturated;
  }

  public getPressure(): number {
    if (this.policy.maxCapacity <= 0) return 1;
    return Math.min(1, Math.max(0, this.size / this.policy.maxCapacity));
  }

  private compactBuffer(): void {
    if (this.bufferHead > 0 && (this.bufferHead === this.buffer.length || (this.bufferHead >= 64 && this.bufferHead * 2 >= this.buffer.length))) {
      this.buffer = this.bufferHead === this.buffer.length ? [] : this.buffer.slice(this.bufferHead);
      this.bufferHead = 0;
    }
  }

  private compactThrottle(): void {
    if (this.throttleHead > 0 && (this.throttleHead === this.throttleQueue.length || (this.throttleHead >= 64 && this.throttleHead * 2 >= this.throttleQueue.length))) {
      this.throttleQueue = this.throttleHead === this.throttleQueue.length ? [] : this.throttleQueue.slice(this.throttleHead);
      this.throttleHead = 0;
    }
  }

  private shiftBuffer(): T | undefined {
    if (this.bufferHead >= this.buffer.length) return undefined;
    const item = this.buffer[this.bufferHead++];
    this.compactBuffer();
    return item;
  }

  private shiftThrottle(): ThrottleWaiter | undefined {
    if (this.throttleHead >= this.throttleQueue.length) return undefined;
    const waiter = this.throttleQueue[this.throttleHead++];
    this.compactThrottle();
    return waiter;
  }

  private updateHysteresis(): void {
    const len = this.size;
    if (!this.saturated && len >= this.policy.highWatermark) {
      this.saturated = true;
    } else if (this.saturated && len <= this.policy.lowWatermark) {
      this.saturated = false;
      this.releaseThrottled();
    }
  }

  private releaseThrottled(): void {
    while (!this.saturated && this.size < this.policy.maxCapacity && this.throttleHead < this.throttleQueue.length) {
      const waiter = this.shiftThrottle();
      if (!waiter) break;
      waiter.cleanup();
      if (waiter.signal?.aborted) {
        waiter.resolve(err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Throttled producer aborted", 499)));
        continue;
      }
      waiter.resolve(ok(undefined));
    }
  }

  public tryEnqueue(item: T): Result<BackpressureEnqueueResult<T>, ResilienceRuntimeError> {
    this.updateHysteresis();

    const len = this.size;
    if (len >= this.policy.highWatermark || len >= this.policy.maxCapacity || this.saturated) {
      this.saturated = true;
      if (this.policy.strategy === "REJECT_FAST" || this.policy.strategy === "THROTTLE_PRODUCER") {
        return err(
          new ResilienceRuntimeError("BACKPRESSURE_SATURATED", "Backpressure high watermark reached", 429)
        );
      }

      if (this.policy.strategy === "DROP_OLDEST") {
        const dropped = this.shiftBuffer();
        this.buffer.push(item);
        this.updateHysteresis();
        const res: BackpressureEnqueueResult<T> = dropped !== undefined
          ? { accepted: true, droppedItem: dropped, pressure: this.getPressure(), saturated: this.saturated }
          : { accepted: true, pressure: this.getPressure(), saturated: this.saturated };
        return ok(res);
      }

      // DROP_NEWEST
      return ok({
        accepted: false,
        droppedItem: item,
        pressure: this.getPressure(),
        saturated: this.saturated
      });
    }

    this.buffer.push(item);
    this.updateHysteresis();
    return ok({
      accepted: true,
      pressure: this.getPressure(),
      saturated: this.saturated
    });
  }

  public async enqueue(
    context: ExecutionContext,
    item: T
  ): Promise<Result<BackpressureEnqueueResult<T>, ResilienceRuntimeError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(
        new ResilienceRuntimeError(
          context.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
          ctxCheck.error.message,
          ctxCheck.error.statusCode
        )
      );
    }

    if (this.policy.strategy === "THROTTLE_PRODUCER" && (this.saturated || this.size >= this.policy.highWatermark)) {
      this.saturated = true;
      const waitRes = await this.waitForLowWatermark(context.signal);
      if (!waitRes.ok) return waitRes;
    }

    return this.tryEnqueue(item);
  }

  private waitForLowWatermark(signal?: AbortSignal): Promise<Result<void, ResilienceRuntimeError>> {
    if (signal?.aborted) {
      return Promise.resolve(err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Producer aborted before wait", 499)));
    }
    return new Promise((resolve) => {
      let waiterRef: ThrottleWaiter | undefined;
      const onAbort = (): void => {
        if (waiterRef) {
          const idx = this.throttleQueue.indexOf(waiterRef, this.throttleHead);
          if (idx >= 0) this.throttleQueue.splice(idx, 1);
        }
        cleanup();
        resolve(err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Throttled producer aborted", 499)));
      };
      const cleanup = (): void => {
        signal?.removeEventListener("abort", onAbort);
      };
      const waiter: ThrottleWaiter = { signal, cleanup, resolve };
      waiterRef = waiter;
      this.throttleQueue.push(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  public dequeue(): T | undefined {
    const item = this.shiftBuffer();
    this.updateHysteresis();
    return item;
  }

  public snapshot(): readonly T[] {
    return this.buffer.slice(this.bufferHead);
  }
}
