// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { JobStatus, JobStorePort, ScheduledJobRecord } from "./contracts.js";
import { compareJobsDeterministic } from "./deterministic-queue.js";
import { SchedulerError } from "./errors.js";

export class InMemoryJobStore implements JobStorePort {
  private readonly records = new Map<string, ScheduledJobRecord>();
  private readonly idempotencyIndex = new Map<string, string>();

  private idemKey(tenantId: string, key: string): string {
    return `${tenantId}::${key}`;
  }

  public async saveNew(
    record: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    if (context.signal?.aborted) {
      return err(new SchedulerError("EXECUTION_ABORTED", "saveNew aborted", 499));
    }
    if (record.idempotencyKey !== undefined) {
      const ik = this.idemKey(record.tenantId, record.idempotencyKey);
      if (this.idempotencyIndex.has(ik)) {
        return err(
          new SchedulerError(
            "DUPLICATE_IDEMPOTENCY_KEY",
            `Duplicate idempotencyKey for tenant ${record.tenantId}`,
            409
          )
        );
      }
      this.idempotencyIndex.set(ik, record.jobId);
    }
    this.records.set(record.jobId, record);
    return ok(record);
  }

  public async findById(
    jobId: string,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>> {
    const rec = this.records.get(jobId);
    if (!rec || rec.tenantId !== context.tenantId) return ok(undefined);
    return ok(rec);
  }

  public async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string
  ): Promise<Result<ScheduledJobRecord | undefined, SchedulerError>> {
    const jobId = this.idempotencyIndex.get(this.idemKey(tenantId, idempotencyKey));
    if (!jobId) return ok(undefined);
    return ok(this.records.get(jobId));
  }

  public async listDue(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>> {
    const due: ScheduledJobRecord[] = [];
    for (const rec of this.records.values()) {
      if (rec.tenantId !== context.tenantId) continue;
      if ((rec.status === "pending" || rec.status === "retry_scheduled") && rec.runAtMs <= nowMs) {
        due.push(rec);
      }
    }
    due.sort(compareJobsDeterministic);
    return ok(due.slice(0, Math.max(0, limit)));
  }

  public async compareAndSwap(
    expectedStatus: JobStatus,
    next: ScheduledJobRecord,
    context: ExecutionContext
  ): Promise<Result<ScheduledJobRecord, SchedulerError>> {
    const current = this.records.get(next.jobId);
    if (!current || current.tenantId !== context.tenantId) {
      return err(new SchedulerError("JOB_NOT_FOUND", `Job not found: ${next.jobId}`, 404));
    }
    if (current.status !== expectedStatus) {
      return err(
        new SchedulerError(
          "INVALID_STATE_TRANSITION",
          `CAS mismatch for ${next.jobId}: expected ${expectedStatus}, actual ${current.status}`,
          409
        )
      );
    }
    this.records.set(next.jobId, next);
    return ok(next);
  }

  public async listExpiredLeases(
    nowMs: number,
    limit: number,
    context: ExecutionContext
  ): Promise<Result<readonly ScheduledJobRecord[], SchedulerError>> {
    const expired: ScheduledJobRecord[] = [];
    for (const rec of this.records.values()) {
      if (rec.tenantId !== context.tenantId) continue;
      if (
        rec.status === "running" &&
        rec.leaseExpiresAtMs !== undefined &&
        nowMs >= rec.leaseExpiresAtMs
      ) {
        expired.push(rec);
      }
    }
    expired.sort(compareJobsDeterministic);
    return ok(expired.slice(0, Math.max(0, limit)));
  }

  public countByStatus(): Record<JobStatus, number> {
    const counts: Record<JobStatus, number> = {
      pending: 0,
      queued: 0,
      running: 0,
      retry_scheduled: 0,
      succeeded: 0,
      dead_letter: 0,
      cancelled: 0
    };
    for (const rec of this.records.values()) {
      counts[rec.status] += 1;
    }
    return counts;
  }
}
