// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { ResilienceRuntimeError, type FlowControlPolicy, type FlowPermit } from "./types.js";

interface Waiter {
  readonly tenantId: string;
  readonly priority: number;
  readonly enqueuedAtMs: number;
  readonly sequence: number;
  readonly signal: AbortSignal | undefined;
  readonly cleanupAbort: () => void;
  readonly resolve: (res: Result<FlowPermit, ResilienceRuntimeError>) => void;
}

interface PartitionState {
  active: number;
  queue: Waiter[];
  dispatchedCount: number;
}

export interface FlowControllerOptions {
  readonly policy: FlowControlPolicy;
  readonly clock?: ClockProvider;
}

export class FlowController {
  private readonly policy: FlowControlPolicy;
  private readonly clock: ClockProvider;
  private readonly partitions = new Map<string, PartitionState>();
  private nextSequence = 0;

  public constructor(options: FlowControllerOptions) {
    this.policy = options.policy;
    this.clock = options.clock ?? new SystemClock();
  }

  public getActiveCount(tenantId: string): number {
    return this.partitions.get(tenantId)?.active ?? 0;
  }

  public getQueueDepth(tenantId: string): number {
    const part = this.partitions.get(tenantId);
    if (!part) return 0;
    this.pruneExpired(part);
    return part.queue.length;
  }

  private getOrCreate(tenantId: string): PartitionState {
    let part = this.partitions.get(tenantId);
    if (!part) {
      part = { active: 0, queue: [], dispatchedCount: 0 };
      this.partitions.set(tenantId, part);
    }
    return part;
  }

  private makePermit(part: PartitionState, tenantId: string, priority: number): FlowPermit {
    let released = false;
    part.active += 1;
    part.dispatchedCount += 1;
    const acquiredAtMs = this.clock.nowMs();

    return {
      tenantId,
      priority,
      acquiredAtMs,
      release: (): void => {
        if (released) return;
        released = true;
        part.active = Math.max(0, part.active - 1);
        this.dispatchNext(part);
      }
    };
  }

  public pruneExpiredTimeouts(tenantId?: string): number {
    let expired = 0;
    if (tenantId !== undefined) {
      const part = this.partitions.get(tenantId);
      if (part) expired += this.pruneExpired(part);
      return expired;
    }
    for (const part of this.partitions.values()) {
      expired += this.pruneExpired(part);
    }
    return expired;
  }

  private pruneExpired(part: PartitionState): number {
    const now = this.clock.nowMs();
    let removed = 0;
    for (let i = part.queue.length - 1; i >= 0; i--) {
      const w = part.queue[i];
      if (!w) continue;
      if (now - w.enqueuedAtMs >= this.policy.queueTimeoutMs) {
        part.queue.splice(i, 1);
        w.cleanupAbort();
        w.resolve(
          err(new ResilienceRuntimeError("QUEUE_TIMEOUT", "Flow control queue wait timed out", 504))
        );
        removed += 1;
      }
    }
    return removed;
  }

  private pickNextIndex(part: PartitionState): number {
    if (part.queue.length === 0) return -1;
    if (this.policy.fairnessStrategy === "PRIORITY") {
      let bestIdx = 0;
      let best = part.queue[0];
      for (let i = 1; i < part.queue.length; i++) {
        const candidate = part.queue[i];
        if (!candidate || !best) continue;
        if (candidate.priority > best.priority || (candidate.priority === best.priority && candidate.sequence < best.sequence)) {
          bestIdx = i;
          best = candidate;
        }
      }
      return bestIdx;
    }
    return 0;
  }

  private dispatchNext(part: PartitionState): void {
    this.pruneExpired(part);
    while (part.active < this.policy.maxConcurrent && part.queue.length > 0) {
      const idx = this.pickNextIndex(part);
      if (idx < 0) break;
      const [waiter] = part.queue.splice(idx, 1);
      if (!waiter) break;
      waiter.cleanupAbort();
      if (waiter.signal?.aborted) {
        waiter.resolve(err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Queued request was aborted", 499)));
        continue;
      }
      waiter.resolve(ok(this.makePermit(part, waiter.tenantId, waiter.priority)));
    }
  }

  public acquire(
    context: ExecutionContext,
    priority = 0
  ): Promise<Result<FlowPermit, ResilienceRuntimeError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return Promise.resolve(
        err(
          new ResilienceRuntimeError(
            context.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
            ctxCheck.error.message,
            ctxCheck.error.statusCode
          )
        )
      );
    }

    const part = this.getOrCreate(context.tenantId);
    this.pruneExpired(part);

    if (part.active < this.policy.maxConcurrent) {
      return Promise.resolve(ok(this.makePermit(part, context.tenantId, priority)));
    }

    if (part.queue.length >= this.policy.maxQueueDepth) {
      return Promise.resolve(
        err(new ResilienceRuntimeError("BULKHEAD_SATURATED", "Bulkhead queue depth exceeded", 429))
      );
    }

    return new Promise((resolve) => {
      let waiterRef: Waiter | undefined;

      const onAbort = (): void => {
        if (!waiterRef) return;
        const idx = part.queue.indexOf(waiterRef);
        if (idx >= 0) {
          part.queue.splice(idx, 1);
        }
        cleanupAbort();
        resolve(err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Queued request aborted by signal", 499)));
      };

      const cleanupAbort = (): void => {
        context.signal?.removeEventListener("abort", onAbort);
      };

      const waiter: Waiter = {
        tenantId: context.tenantId,
        priority,
        enqueuedAtMs: this.clock.nowMs(),
        sequence: this.nextSequence++,
        signal: context.signal,
        cleanupAbort,
        resolve
      };
      waiterRef = waiter;

      part.queue.push(waiter);
      context.signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
}
