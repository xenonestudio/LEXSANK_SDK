// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ScheduledJobRecord } from "./contracts.js";
import { SchedulerError } from "./errors.js";

export function compareJobsDeterministic(a: ScheduledJobRecord, b: ScheduledJobRecord): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.runAtMs !== b.runAtMs) return a.runAtMs < b.runAtMs ? -1 : 1;
  if (a.sequence !== b.sequence) return a.sequence < b.sequence ? -1 : 1;
  if (a.jobId === b.jobId) return 0;
  return a.jobId < b.jobId ? -1 : 1;
}

export class DeterministicJobQueue {
  private readonly maxQueueSize: number;
  private readonly items: ScheduledJobRecord[] = [];
  private readonly seenIds = new Set<string>();

  public constructor(maxQueueSize: number) {
    this.maxQueueSize = Math.max(1, maxQueueSize);
  }

  public get size(): number {
    return this.items.length;
  }

  public enqueue(job: ScheduledJobRecord): Result<void, SchedulerError> {
    if (this.seenIds.has(job.jobId)) {
      return ok(undefined);
    }
    if (this.items.length >= this.maxQueueSize) {
      return err(
        new SchedulerError(
          "QUEUE_CAPACITY_EXCEEDED",
          `Scheduler queue capacity (${this.maxQueueSize}) exceeded`,
          429
        )
      );
    }
    this.items.push(job);
    this.seenIds.add(job.jobId);
    this.items.sort(compareJobsDeterministic);
    return ok(undefined);
  }

  public dequeue(): ScheduledJobRecord | undefined {
    const item = this.items.shift();
    if (item) {
      this.seenIds.delete(item.jobId);
    }
    return item;
  }

  public remove(jobId: string): boolean {
    if (!this.seenIds.has(jobId)) return false;
    const idx = this.items.findIndex((j) => j.jobId === jobId);
    if (idx >= 0) {
      this.items.splice(idx, 1);
      this.seenIds.delete(jobId);
      return true;
    }
    return false;
  }
}
