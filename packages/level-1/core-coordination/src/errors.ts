// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type CoordinationErrorCode =
  | "LOCK_ALREADY_HELD"
  | "LOCK_NOT_OWNED"
  | "LEASE_EXPIRED"
  | "FENCING_TOKEN_STALE"
  | "QUORUM_NOT_REACHED"
  | "TERM_OUTDATED"
  | "OPERATION_ABORTED"
  | "CAPACITY_EXCEEDED"
  | "INVALID_ARGUMENT";

export class CoordinationError extends KernelError {
  public readonly coordinationCode: CoordinationErrorCode;

  public constructor(
    code: CoordinationErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super({ code, message, statusCode: 409, ...(details ? { details } : {}) });
    this.name = "CoordinationError";
    this.coordinationCode = code;
  }
}
