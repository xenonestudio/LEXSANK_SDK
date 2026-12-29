// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type AccessErrorCode =
  | "INVALID_INPUT"
  | "TENANT_MISMATCH"
  | "POLICY_EVALUATION_ABORTED"
  | "POLICY_STORE_ERROR"
  | "AUDIT_EMIT_ERROR"
  | "CACHE_ERROR";

export class AccessError extends KernelError {
  public readonly accessCode: AccessErrorCode;

  public constructor(
    code: AccessErrorCode,
    message: string,
    statusCode = 403,
    details?: Record<string, unknown>
  ) {
    super(details ? { code, message, statusCode, details } : { code, message, statusCode });
    this.name = "AccessError";
    this.accessCode = code;
  }
}
