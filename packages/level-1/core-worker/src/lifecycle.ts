// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { WorkerHealthSnapshot, WorkerState } from "./contracts.js";
import { WorkerError } from "./errors.js";

const TRANSITIONS: Readonly<Record<WorkerState, readonly WorkerState[]>> = {
  IDLE: ["INITIALIZING", "TERMINATED"],
  INITIALIZING: ["READY", "FAILED", "TERMINATED"],
  READY: ["RUNNING", "DRAINING", "FAILED", "TERMINATED"],
  RUNNING: ["READY", "DRAINING", "FAILED", "TERMINATED"],
  DRAINING: ["TERMINATED", "FAILED"],
  FAILED: ["TERMINATED", "INITIALIZING"],
  TERMINATED: []
};

export function canTransitionWorker(from: WorkerState, to: WorkerState): boolean {
  return TRANSITIONS[from].includes(to);
}

export class WorkerLifecycleMachine {
  private readonly workerId: string;
  private currentState: WorkerState = "IDLE";
  private lastTransitionAtMs: number;
  private lastHeartbeatAtMs: number;
  public activeTasks = 0;
  public queuedTasks = 0;
  public completedTasks = 0;
  public failedTasks = 0;
  public timedOutTasks = 0;

  public constructor(workerId: string, initialNowMs = 0) {
    this.workerId = workerId;
    this.lastTransitionAtMs = initialNowMs;
    this.lastHeartbeatAtMs = initialNowMs;
  }

  public get state(): WorkerState {
    return this.currentState;
  }

  public transition(to: WorkerState, nowMs: number): Result<WorkerState, WorkerError> {
    if (!canTransitionWorker(this.currentState, to)) {
      return err(
        new WorkerError(
          "WORKER_STATE_INVALID",
          `Invalid worker transition: ${this.currentState} -> ${to}`,
          409
        )
      );
    }
    this.currentState = to;
    this.lastTransitionAtMs = nowMs;
    return ok(this.currentState);
  }

  public recordHeartbeat(nowMs: number): void {
    this.lastHeartbeatAtMs = nowMs;
  }

  public snapshot(): WorkerHealthSnapshot {
    return {
      workerId: this.workerId,
      state: this.currentState,
      activeTasks: this.activeTasks,
      queuedTasks: this.queuedTasks,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      timedOutTasks: this.timedOutTasks,
      lastTransitionAtMs: this.lastTransitionAtMs,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs
    };
  }
}
