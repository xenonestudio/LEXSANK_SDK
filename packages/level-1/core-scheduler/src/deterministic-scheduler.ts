// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { createIdGenerator, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import type {
  JobDefinition,
  JobExecutionOutcome,
  JobStorePort,
  RetryPolicy,
  ScheduledJobRecord,
  SchedulerOptions
} from "./contracts.js";
import { DeterministicJobQueue } from "./deterministic-queue.js";
import { SchedulerError } from "./errors.js";
import { planNextRetry } from "./retry-planner.js";
import { assertJobTransition } from "./state-machine.js";

export class DeterministicScheduler {
  private readonly clock: ClockProvider;
  private readonly store: JobStorePort;
  private readonly queue: DeterministicJobQueue;
  private readonly defaultRetryPolicy: RetryPolicy;
  private readonly defaultLeaseMs: number;
  private readonly workerId: string;
  private readonly idGenerator: IdGenerator;
  private readonly randomFn: (() => number) | undefined;
  private sequence = 0;

  public constructor(options: SchedulerOptions) {
    this.clock = options.clock;
    this.store = options.store;
    this.queue = new DeterministicJobQueue(options.maxQueueSize);
    this.defaultRetryPolicy = options.defaultRetryPolicy;
    this.defaultLeaseMs = Math.max(1, options.defaultLeaseMs);
    this.workerId = options.workerId;
    this.idGenerator = createIdGenerator(options.clock);
    this.randomFn = options.randomFn;
  }

  public get queueSize(): number {
    return this.queue.size;
  }

  public async schedule<TPayload>(
    definition: JobDefinition<TPayload>,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SchedulerError("EXECUTION_ABORTED", active.error.message, active.error.statusCode));
    }
    if (!definition.topic.trim()) {
      return err(new SchedulerError("INVALID_JOB_INPUT", "Job topic must not be empty", 400));
    }

    if (definition.idempotencyKey !== undefined) {
      const existing = await this.store.findByIdempotencyKey(
        context.tenantId,
        definition.idempotencyKey,
        context
      );
      if (!existing.ok) return existing;
      if (existing.value !== undefined) {
        return err(
          new SchedulerError(
            "DUPLICATE_IDEMPOTENCY_KEY",
            `Job already exists for idempotencyKey ${definition.idempotencyKey}`,
            409
          )
        );
      }
    }

    const nowMs = this.clock.nowMs();
    const safePayload =
      definition.payload !== null && typeof definition.payload === "object"
        ? redactObject(definition.payload as Record<string, unknown>)
        : definition.payload;

    const record: ScheduledJobRecord = {
      jobId: this.idGenerator.nextId("job"),
      tenantId: context.tenantId,
      correlationId: context.correlationId,
      topic: definition.topic,
      payloadCanonicalJson: canonicalJson(safePayload),
      status: "pending",
      priority: definition.priority ?? 0,
      sequence: this.sequence++,
      attempt: 0,
      maxAttempts: Math.max(1, definition.retryPolicy?.maxAttempts ?? this.defaultRetryPolicy.maxAttempts),
      runAtMs: definition.runAtMs ?? nowMs,
      ...(definition.idempotencyKey !== undefined ? { idempotencyKey: definition.idempotencyKey } : {}),
      createdAtMs: nowMs,
      updatedAtMs: nowMs
    };

    return this.store.saveNew(record, context);
  }

  public async tick(
    context: ExecutionContext,
    limit = 64
  ): Promise<Result<number, SchedulerError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SchedulerError("EXECUTION_ABORTED", active.error.message, active.error.statusCode));
    }

    const nowMs = this.clock.nowMs();
    const dueRes = await this.store.listDue(nowMs, limit, context);
    if (!dueRes.ok) return dueRes;

    let enqueued = 0;
    for (const job of dueRes.value) {
      const tr = assertJobTransition(job.status, "queued");
      if (!tr.ok) continue;

      const updated: ScheduledJobRecord = { ...job, status: "queued", updatedAtMs: nowMs };
      const qRes = this.queue.enqueue(updated);
      if (!qRes.ok) return qRes;

      const cas = await this.store.compareAndSwap(job.status, updated, context);
      if (!cas.ok) {
        this.queue.remove(job.jobId);
        return cas;
      }
      enqueued += 1;
    }

    return ok(enqueued);
  }

  public async claimNext(
    context: ExecutionContext,
    leaseMs?: number
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SchedulerError("EXECUTION_ABORTED", active.error.message, active.error.statusCode));
    }

    const next = this.queue.dequeue();
    if (!next) return ok(undefined);

    const nowMs = this.clock.nowMs();
    const running: ScheduledJobRecord = {
      ...next,
      status: "running",
      attempt: next.attempt + 1,
      leaseOwner: this.workerId,
      leaseExpiresAtMs: nowMs + Math.max(1, leaseMs ?? this.defaultLeaseMs),
      updatedAtMs: nowMs
    };

    const cas = await this.store.compareAndSwap("queued", running, context);
    if (!cas.ok) return cas;
    return ok(cas.value);
  }

  public async complete(
    jobId: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    const findRes = await this.store.findById(jobId, context);
    if (!findRes.ok) return findRes;
    if (!findRes.value) {
      return err(new SchedulerError("JOB_NOT_FOUND", `Job not found: ${jobId}`, 404));
    }
    const tr = assertJobTransition(findRes.value.status, "succeeded");
    if (!tr.ok) return tr;

    const nowMs = this.clock.nowMs();
    const { leaseOwner: _lo, leaseExpiresAtMs: _le, ...rest } = findRes.value;
    void _lo;
    void _le;
    return this.store.compareAndSwap(
      "running",
      { ...rest, status: "succeeded", updatedAtMs: nowMs },
      context
    );
  }

  public async fail(
    jobId: string,
    outcome: JobExecutionOutcome,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    const findRes = await this.store.findById(jobId, context);
    if (!findRes.ok) return findRes;
    const current = findRes.value;
    if (!current) {
      return err(new SchedulerError("JOB_NOT_FOUND", `Job not found: ${jobId}`, 404));
    }
    if (current.status !== "running") {
      return err(
        new SchedulerError("INVALID_STATE_TRANSITION", `Cannot fail job in status ${current.status}`, 409)
      );
    }

    const nowMs = this.clock.nowMs();
    const policy: RetryPolicy = {
      ...this.defaultRetryPolicy,
      maxAttempts: current.maxAttempts
    };
    const plan = planNextRetry(current.attempt, nowMs, policy, outcome.retryable ?? true, this.randomFn);

    const { leaseOwner: _lo, leaseExpiresAtMs: _le, ...rest } = current;
    void _lo;
    void _le;

    const next: ScheduledJobRecord = {
      ...rest,
      status: plan.shouldRetry ? "retry_scheduled" : "dead_letter",
      runAtMs: plan.nextRunAtMs,
      ...(outcome.errorCode !== undefined ? { lastErrorCode: outcome.errorCode } : {}),
      ...(outcome.errorMessage !== undefined ? { lastErrorMessage: outcome.errorMessage } : {}),
      updatedAtMs: nowMs
    };

    return this.store.compareAndSwap("running", next, context);
  }

  public async recoverExpiredLeases(
    context: ExecutionContext,
    limit = 32
  ): Promise<Result<number, SchedulerError>> {
    const nowMs = this.clock.nowMs();
    const expRes = await this.store.listExpiredLeases(nowMs, limit, context);
    if (!expRes.ok) return expRes;

    let recovered = 0;
    for (const job of expRes.value) {
      const { leaseOwner: _lo, leaseExpiresAtMs: _le, ...rest } = job;
      void _lo;
      void _le;
      const nextStatus = job.attempt >= job.maxAttempts ? "dead_letter" : "retry_scheduled";
      const cas = await this.store.compareAndSwap(
        "running",
        {
          ...rest,
          status: nextStatus,
          runAtMs: nowMs,
          lastErrorCode: "LEASE_EXPIRED",
          updatedAtMs: nowMs
        },
        context
      );
      if (cas.ok) recovered += 1;
    }
    return ok(recovered);
  }

  public async cancel(
    jobId: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    const findRes = await this.store.findById(jobId, context);
    if (!findRes.ok) return findRes;
    const current = findRes.value;
    if (!current) {
      return err(new SchedulerError("JOB_NOT_FOUND", `Job not found: ${jobId}`, 404));
    }
    const tr = assertJobTransition(current.status, "cancelled");
    if (!tr.ok) return tr;

    this.queue.remove(jobId);
    const nowMs = this.clock.nowMs();
    const { leaseOwner: _lo, leaseExpiresAtMs: _le, ...rest } = current;
    void _lo;
    void _le;
    return this.store.compareAndSwap(
      current.status,
      { ...rest, status: "cancelled", updatedAtMs: nowMs },
      context
    );
  }
}
