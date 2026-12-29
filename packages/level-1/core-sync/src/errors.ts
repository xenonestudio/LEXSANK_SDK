// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type SyncErrorCode =
  | "SYNC_CONFLICT_VERSION"
  | "SYNC_STALE_FENCING_TOKEN"
  | "SYNC_CAUSAL_GAP"
  | "SYNC_CLOCK_DRIFT_EXCEEDED"
  | "SYNC_DUPLICATE_MUTATION"
  | "SYNC_PAYLOAD_HASH_MISMATCH"
  | "SYNC_ABORTED"
  | "SYNC_PORT_FAILURE";

export class SyncError extends KernelError {
  public readonly syncCode: SyncErrorCode;

  public constructor(
    code: SyncErrorCode,
    message: string,
    statusCode = 409,
    details?: Record<string, unknown>
  ) {
    super(details ? { code, message, statusCode, details } : { code, message, statusCode });
    this.name = "SyncError";
    this.syncCode = code;
  }
}
