// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { SchedulerError } from "./errors.js";

export type JobStatus =
  | "pending"
  | "queued"
  | "running"
  | "retry_scheduled"
  | "succeeded"
  | "dead_letter"
  | "cancelled";

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly backoffFactor: number;
  readonly jitterRatio?: number;
}

export interface JobDefinition<TPayload = unknown> {
  readonly topic: string;
  readonly payload: TPayload;
  readonly priority?: number;
  readonly runAtMs?: number;
  readonly idempotencyKey?: string;
  readonly retryPolicy?: RetryPolicy;
  readonly maxLeaseMs?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ScheduledJobRecord {
  readonly jobId: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly topic: string;
  readonly payloadCanonicalJson: string;
  readonly status: JobStatus;
  readonly priority: number;
  readonly sequence: number;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly runAtMs: number;
  readonly leaseOwner?: string;
  readonly leaseExpiresAtMs?: number;
  readonly idempotencyKey?: string;
  readonly lastErrorCode?: string;
  readonly lastErrorMessage?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface JobExecutionOutcome {
  readonly retryable?: boolean;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface JobHandler {
  execute(
    job: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<void, SchedulerError>>;
}

export interface JobStorePort {
  saveNew(
    record: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>>;
  findById(
    jobId: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>>;
  findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>>;
  listDue(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>>;
  compareAndSwap(
    expectedStatus: JobStatus,
    next: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>>;
  listExpiredLeases(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>>;
}

export interface SchedulerOptions {
  readonly clock: ClockProvider;
  readonly store: JobStorePort;
  readonly maxQueueSize: number;
  readonly defaultRetryPolicy: RetryPolicy;
  readonly defaultLeaseMs: number;
  readonly workerId: string;
  readonly randomFn?: () => number;
}

export interface SchedulerSnapshot {
  readonly pendingCount: number;
  readonly queuedCount: number;
  readonly runningCount: number;
  readonly retryScheduledCount: number;
  readonly deadLetterCount: number;
  readonly lastTickAtMs: number;
}
