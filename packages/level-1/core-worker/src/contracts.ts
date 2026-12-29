// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { WorkerError } from "./errors.js";

export interface ResourceBudget {
  readonly maxConcurrency: number;
  readonly maxQueueSize: number;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly timeoutMs: number;
  readonly maxMemoryBytes?: number;
  readonly maxRetries: number;
}

export interface IsolationPolicy {
  readonly allowNetwork: boolean;
  readonly allowFileSystem: boolean;
  readonly allowedCapabilities: readonly string[];
  readonly singleUse: boolean;
}

export interface WorkerTaskEnvelope<TInput = unknown> {
  readonly taskId: string;
  readonly taskType: string;
  readonly idempotencyKey?: string;
  readonly payload: TInput;
  readonly context: ExecutionContext;
  readonly budgetOverrides?: Partial<Pick<ResourceBudget, "timeoutMs" | "maxInputBytes" | "maxOutputBytes">>;
  readonly submittedAtMs: number;
}

export interface WorkerExecutionMetrics {
  readonly queueWaitMs: number;
  readonly executionMs: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly attempt: number;
}

export interface WorkerTaskResult<TOutput = unknown> {
  readonly taskId: string;
  readonly taskType: string;
  readonly output: TOutput;
  readonly metrics: WorkerExecutionMetrics;
  readonly finishedAtMs: number;
}

export type WorkerState =
  | "IDLE"
  | "INITIALIZING"
  | "READY"
  | "RUNNING"
  | "DRAINING"
  | "TERMINATED"
  | "FAILED";

export interface WorkerHealthSnapshot {
  readonly workerId: string;
  readonly state: WorkerState;
  readonly activeTasks: number;
  readonly queuedTasks: number;
  readonly completedTasks: number;
  readonly failedTasks: number;
  readonly timedOutTasks: number;
  readonly lastTransitionAtMs: number;
  readonly lastHeartbeatAtMs: number;
}

export interface WorkerEventSink {
  emit(eventType: string, payload: Record<string, unknown>, context: ExecutionContext): void;
}

export interface WorkerRuntimeAdapter {
  readonly runtimeId: string;
  initialize(
    policy: IsolationPolicy,
    budget: ResourceBudget,
    signal?: AbortSignal
  ): Promise<Result<void, WorkerError>>;
  execute<TInput, TOutput>(
    task: WorkerTaskEnvelope<TInput>,
    policy: IsolationPolicy,
    effectiveBudget: ResourceBudget,
    signal: AbortSignal
  ): Promise<Result<TOutput, WorkerError>>;
  heartbeat(signal?: AbortSignal): Promise<Result<{ readonly ok: boolean }, WorkerError>>;
  terminate(reason: string): Promise<Result<void, WorkerError>>;
}
