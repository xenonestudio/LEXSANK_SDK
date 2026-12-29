// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  createEventEnvelope,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import {
  abortableSleep,
  computeBackoffMs,
  InMemoryIdempotencyStore,
  SlidingWindowRateLimiter
} from "@lexsank/core-resilience";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import type {
  IsolationPolicy,
  ResourceBudget,
  WorkerEventSink,
  WorkerHealthSnapshot,
  WorkerRuntimeAdapter,
  WorkerTaskEnvelope,
  WorkerTaskResult
} from "./contracts.js";
import { WorkerError } from "./errors.js";
import { WorkerLifecycleMachine } from "./lifecycle.js";
import {
  applyBudgetOverrides,
  isTaskTypeAllowed,
  measureCanonicalBytes,
  validateResourceBudget
} from "./policy.js";

export interface WorkerSupervisorOptions {
  readonly workerId: string;
  readonly adapter: WorkerRuntimeAdapter;
  readonly policy: IsolationPolicy;
  readonly budget: ResourceBudget;
  readonly allowedTaskPatterns: readonly string[];
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
  readonly eventSink?: WorkerEventSink;
  readonly rateLimiter?: SlidingWindowRateLimiter;
  readonly idempotencyTtlMs?: number;
}

export class WorkerSupervisor {
  private readonly adapter: WorkerRuntimeAdapter;
  private readonly policy: IsolationPolicy;
  private readonly budget: ResourceBudget;
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly eventSink: WorkerEventSink | undefined;
  private readonly rateLimiter: SlidingWindowRateLimiter | undefined;
  private readonly lifecycle: WorkerLifecycleMachine;
  private readonly taskPatterns = new PatternIndex<boolean>(":");
  private readonly idempotencyStore: InMemoryIdempotencyStore<WorkerTaskResult>;

  public constructor(options: WorkerSupervisorOptions) {
    this.adapter = options.adapter;
    this.policy = options.policy;
    this.budget = options.budget;
    this.clock = options.clock ?? new SystemClock();
    this.idGenerator = options.idGenerator ?? createIdGenerator(this.clock);
    this.eventSink = options.eventSink;
    this.rateLimiter = options.rateLimiter;
    this.lifecycle = new WorkerLifecycleMachine(options.workerId, this.clock.nowMs());
    for (const pat of options.allowedTaskPatterns) {
      this.taskPatterns.add(pat, true);
    }
    this.idempotencyStore = new InMemoryIdempotencyStore<WorkerTaskResult>({
      maxEntries: 1024,
      defaultTtlMs: options.idempotencyTtlMs ?? 60_000,
      clock: this.clock
    });
  }

  public health(): WorkerHealthSnapshot {
    return this.lifecycle.snapshot();
  }

  private emitEvent(eventType: string, payload: Record<string, unknown>, context: ExecutionContext): void {
    if (!this.eventSink) return;
    const redacted = redactObject(payload);
    const env = createEventEnvelope({
      type: eventType,
      payload: redacted,
      context,
      clock: this.clock,
      idGenerator: this.idGenerator
    });
    if (env.ok) {
      this.eventSink.emit(eventType, redacted, context);
    }
  }

  public async initialize(context: ExecutionContext): Promise<Result<void, WorkerError>> {
    const budgetOk = validateResourceBudget(this.budget);
    if (!budgetOk.ok) return budgetOk;

    const toInit = this.lifecycle.transition("INITIALIZING", this.clock.nowMs());
    if (!toInit.ok) return toInit;

    const initRes = await this.adapter.initialize(this.policy, this.budget, context.signal);
    if (!initRes.ok) {
      this.lifecycle.transition("FAILED", this.clock.nowMs());
      this.emitEvent("worker.init_failed", { code: initRes.error.code }, context);
      return initRes;
    }

    this.lifecycle.transition("READY", this.clock.nowMs());
    this.emitEvent("worker.ready", { runtimeId: this.adapter.runtimeId }, context);
    return ok(undefined);
  }

  public async submit<TInput, TOutput>(
    task: Omit<WorkerTaskEnvelope<TInput>, "submittedAtMs">,
    context: ExecutionContext
  ): Promise<Result<WorkerTaskResult<TOutput>, WorkerError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new WorkerError("WORKER_ABORTED", active.error.message, active.error.statusCode));
    }
    if (this.lifecycle.state === "TERMINATED") {
      return err(new WorkerError("WORKER_TERMINATED", "Worker has been terminated", 503));
    }
    if (this.lifecycle.state !== "READY" && this.lifecycle.state !== "RUNNING") {
      return err(
        new WorkerError("WORKER_STATE_INVALID", `Worker not ready (${this.lifecycle.state})`, 503)
      );
    }
    if (!isTaskTypeAllowed(this.taskPatterns, task.taskType)) {
      return err(
        new WorkerError("WORKER_CAPABILITY_DENIED", `Task type not allowed: ${task.taskType}`, 403)
      );
    }
    if (this.rateLimiter) {
      const rl = this.rateLimiter.consume(context.tenantId, 1);
      if (!rl.ok) {
        return err(new WorkerError("WORKER_RATE_LIMITED", rl.error.message, 429));
      }
    }

    const effectiveBudget = applyBudgetOverrides(this.budget, task.budgetOverrides);
    const inputBytesRes = measureCanonicalBytes(task.payload);
    if (!inputBytesRes.ok) return inputBytesRes;
    if (inputBytesRes.value > effectiveBudget.maxInputBytes) {
      return err(
        new WorkerError(
          "WORKER_PAYLOAD_TOO_LARGE",
          `Input payload (${inputBytesRes.value}B) exceeds limit (${effectiveBudget.maxInputBytes}B)`,
          413
        )
      );
    }

    const idemKey = task.idempotencyKey
      ? `${context.tenantId}:${task.taskType}:${task.idempotencyKey}`
      : undefined;
    if (idemKey !== undefined) {
      const cached = this.idempotencyStore.get(idemKey);
      if (cached !== undefined) return ok(cached as WorkerTaskResult<TOutput>);
    }

    if (this.lifecycle.activeTasks >= this.budget.maxConcurrency) {
      if (this.lifecycle.queuedTasks >= this.budget.maxQueueSize) {
        return err(new WorkerError("WORKER_QUEUE_FULL", "Worker queue is full", 429));
      }
      return err(new WorkerError("WORKER_CONCURRENCY_LIMIT", "Worker concurrency limit reached", 429));
    }

    const submittedAtMs = this.clock.nowMs();
    const envelope: WorkerTaskEnvelope<TInput> = {
      ...task,
      submittedAtMs
    };

    this.lifecycle.activeTasks += 1;
    if (this.lifecycle.state === "READY") {
      this.lifecycle.transition("RUNNING", submittedAtMs);
    }

    const maxAttempts = Math.max(1, effectiveBudget.maxRetries + 1);
    let lastError = new WorkerError("WORKER_EXECUTION_FAILED", "Task execution failed", 500);

    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (context.signal?.aborted) {
          return err(new WorkerError("WORKER_ABORTED", "Task aborted before attempt", 499));
        }

        const ac = new AbortController();
        const onParentAbort = (): void => ac.abort();
        context.signal?.addEventListener("abort", onParentAbort, { once: true });
        const timer = setTimeout(() => ac.abort(), effectiveBudget.timeoutMs);
        const startMs = this.clock.nowMs();

        let execRes: Result<TOutput, WorkerError>;
        try {
          execRes = await this.adapter.execute<TInput, TOutput>(
            envelope,
            this.policy,
            effectiveBudget,
            ac.signal
          );
          if (ac.signal.aborted && !context.signal?.aborted) {
            this.lifecycle.timedOutTasks += 1;
            execRes = err(new WorkerError("WORKER_TIMEOUT", "Worker task timed out", 504));
          }
        } catch (cause) {
          const msg = cause instanceof Error ? cause.message : "Adapter threw unhandled error";
          execRes = err(new WorkerError("WORKER_ADAPTER_FAILED", msg, 500, undefined, cause));
        } finally {
          clearTimeout(timer);
          context.signal?.removeEventListener("abort", onParentAbort);
        }

        if (execRes.ok) {
          const outputBytesRes = measureCanonicalBytes(execRes.value);
          if (!outputBytesRes.ok) return outputBytesRes;
          if (outputBytesRes.value > effectiveBudget.maxOutputBytes) {
            this.lifecycle.failedTasks += 1;
            return err(
              new WorkerError(
                "WORKER_PAYLOAD_TOO_LARGE",
                `Output payload (${outputBytesRes.value}B) exceeds limit (${effectiveBudget.maxOutputBytes}B)`,
                413
              )
            );
          }

          const finishedAtMs = this.clock.nowMs();
          const result: WorkerTaskResult<TOutput> = {
            taskId: task.taskId,
            taskType: task.taskType,
            output: execRes.value,
            metrics: {
              queueWaitMs: 0,
              executionMs: Math.max(0, finishedAtMs - startMs),
              inputBytes: inputBytesRes.value,
              outputBytes: outputBytesRes.value,
              attempt
            },
            finishedAtMs
          };
          this.lifecycle.completedTasks += 1;
          if (idemKey !== undefined) {
            this.idempotencyStore.set(idemKey, result as WorkerTaskResult);
          }
          this.emitEvent("worker.task_completed", { taskId: task.taskId, taskType: task.taskType }, context);
          return ok(result);
        }

        lastError = execRes.error;
        if (attempt >= maxAttempts || lastError.workerCode === "WORKER_ABORTED") {
          break;
        }
        const delayMs = computeBackoffMs(attempt - 1, { baseMs: 10, maxMs: 200, jitterFactor: 0.1 });
        const sleepRes = await abortableSleep(delayMs, context.signal);
        if (!sleepRes.ok) {
          return err(new WorkerError("WORKER_ABORTED", "Task aborted during retry backoff", 499));
        }
      }

      this.lifecycle.failedTasks += 1;
      this.emitEvent("worker.task_failed", { taskId: task.taskId, code: lastError.code }, context);
      return err(lastError);
    } finally {
      this.lifecycle.activeTasks = Math.max(0, this.lifecycle.activeTasks - 1);
      if (this.lifecycle.activeTasks === 0 && this.lifecycle.state === "RUNNING") {
        this.lifecycle.transition("READY", this.clock.nowMs());
      }
    }
  }

  public async terminate(reason: string, context: ExecutionContext): Promise<Result<void, WorkerError>> {
    const tr = this.lifecycle.transition("TERMINATED", this.clock.nowMs());
    if (!tr.ok) return tr;
    const res = await this.adapter.terminate(reason);
    this.emitEvent("worker.terminated", { reason }, context);
    return res;
  }
}
