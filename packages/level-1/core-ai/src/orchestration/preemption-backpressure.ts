// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export type PreemptionReason =
  | "USER_ABORT"
  | "TIMEOUT"
  | "PRIORITY_INVERSION"
  | "RESOURCE_EXHAUSTION";

export interface PreemptiveCancelSignal {
  readonly signalId: string;
  readonly taskId: string;
  readonly reason: PreemptionReason;
  readonly hlcTimestamp: string;
  readonly abortController: AbortController;
}

export class OutOfBandPreemptionBus {
  readonly #activeSignals = new Map<string, AbortController>();

  public register(taskId: string, controller: AbortController): void {
    this.#activeSignals.set(taskId, controller);
  }

  public unregister(taskId: string): void {
    this.#activeSignals.delete(taskId);
  }

  public abort(taskId: string, reason: PreemptionReason): boolean {
    const controller = this.#activeSignals.get(taskId);
    if (controller && !controller.signal.aborted) {
      controller.abort(new Error(`Preemptively aborted due to ${reason}`));
      this.#activeSignals.delete(taskId);
      return true;
    }
    return false;
  }
}

export interface DwrrQueueMetrics {
  readonly queueId: string;
  readonly priorityLevel: number;
  readonly currentDeficit: number;
  readonly pendingTasksCount: number;
  readonly droppedTasksCount: number;
}

export function evaluateDwrrBackpressure(
  queue: DwrrQueueMetrics,
  maxDepth: number
): "ACCEPT" | "BACKPRESSURE_WARN" | "DROP_OLDEST" {
  if (queue.pendingTasksCount >= maxDepth) {
    return queue.priorityLevel > 5 ? "BACKPRESSURE_WARN" : "DROP_OLDEST";
  }
  return "ACCEPT";
}
