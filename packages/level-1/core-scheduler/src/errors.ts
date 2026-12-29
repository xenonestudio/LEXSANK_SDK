// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type SchedulerErrorCode =
  | "INVALID_JOB_INPUT"
  | "DUPLICATE_IDEMPOTENCY_KEY"
  | "JOB_NOT_FOUND"
  | "INVALID_STATE_TRANSITION"
  | "QUEUE_CAPACITY_EXCEEDED"
  | "LEASE_CONFLICT"
  | "HANDLER_NOT_FOUND"
  | "EXECUTION_ABORTED"
  | "PERSISTENCE_FAILURE";

export class SchedulerError extends KernelError {
  public readonly schedulerCode: SchedulerErrorCode;
  public readonly causeDetail?: unknown;

  public constructor(
    code: SchedulerErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details } : {})
    });
    this.name = "SchedulerError";
    this.schedulerCode = code;
    this.causeDetail = cause;
  }
}
