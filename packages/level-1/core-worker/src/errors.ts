// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type WorkerErrorCode =
  | "WORKER_INVALID_SPEC"
  | "WORKER_STATE_INVALID"
  | "WORKER_QUEUE_FULL"
  | "WORKER_CONCURRENCY_LIMIT"
  | "WORKER_PAYLOAD_TOO_LARGE"
  | "WORKER_TIMEOUT"
  | "WORKER_ABORTED"
  | "WORKER_RATE_LIMITED"
  | "WORKER_CAPABILITY_DENIED"
  | "WORKER_EXECUTION_FAILED"
  | "WORKER_ADAPTER_FAILED"
  | "WORKER_TERMINATED";

export class WorkerError extends KernelError {
  public readonly workerCode: WorkerErrorCode;
  public readonly causeDetail: unknown;

  public constructor(
    code: WorkerErrorCode,
    message: string,
    statusCode = 500,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details } : {})
    });
    this.name = "WorkerError";
    this.workerCode = code;
    this.causeDetail = cause;
  }
}
