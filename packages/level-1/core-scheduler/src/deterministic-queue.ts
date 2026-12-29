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
    this.siftUp(this.items.length - 1);
    return ok(undefined);
  }

  public dequeue(): ScheduledJobRecord | undefined {
    const n = this.items.length;
    if (n === 0) return undefined;
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (n > 1) {
      this.items[0] = last;
      this.siftDown(0);
    }
    this.seenIds.delete(top.jobId);
    return top;
  }

  public remove(jobId: string): boolean {
    if (!this.seenIds.has(jobId)) return false;
    const idx = this.items.findIndex((j) => j.jobId === jobId);
    if (idx < 0) return false;
    const lastIdx = this.items.length - 1;
    const last = this.items.pop()!;
    this.seenIds.delete(jobId);
    if (idx < lastIdx) {
      this.items[idx] = last;
      const movedUp = this.siftUp(idx);
      if (movedUp === idx) {
        this.siftDown(idx);
      }
    }
    return true;
  }

  private siftUp(startIdx: number): number {
    let idx = startIdx;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (compareJobsDeterministic(this.items[idx]!, this.items[parentIdx]!) < 0) {
        const tmp = this.items[idx]!;
        this.items[idx] = this.items[parentIdx]!;
        this.items[parentIdx] = tmp;
        idx = parentIdx;
      } else {
        break;
      }
    }
    return idx;
  }

  private siftDown(startIdx: number): void {
    let idx = startIdx;
    const n = this.items.length;
    while (true) {
      const left = (idx << 1) + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < n && compareJobsDeterministic(this.items[left]!, this.items[smallest]!) < 0) {
        smallest = left;
      }
      if (right < n && compareJobsDeterministic(this.items[right]!, this.items[smallest]!) < 0) {
        smallest = right;
      }
      if (smallest === idx) break;
      const tmp = this.items[idx]!;
      this.items[idx] = this.items[smallest]!;
      this.items[smallest] = tmp;
      idx = smallest;
    }
  }
}
