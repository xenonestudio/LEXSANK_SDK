// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { JobStatus } from "./contracts.js";
import { SchedulerError } from "./errors.js";

const VALID_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  pending: ["queued", "cancelled"],
  queued: ["running", "cancelled"],
  running: ["succeeded", "retry_scheduled", "dead_letter", "cancelled", "queued"],
  retry_scheduled: ["queued", "cancelled"],
  succeeded: [],
  dead_letter: [],
  cancelled: []
};

export function canTransitionJob(from: JobStatus, to: JobStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export function assertJobTransition(from: JobStatus, to: JobStatus): Result<void, SchedulerError> {
  if (!canTransitionJob(from, to)) {
    return err(
      new SchedulerError(
        "INVALID_STATE_TRANSITION",
        `Invalid job transition: ${from} -> ${to}`,
        409
      )
    );
  }
  return ok(undefined);
}
