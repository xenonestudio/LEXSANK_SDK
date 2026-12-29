// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError } from "@lexsank/core-kernel";

export type SignatureErrorCode =
  | "SIGNATURE_ABORTED"
  | "SIGNATURE_INVALID"
  | "SIGNATURE_MALFORMED"
  | "SIGNATURE_EXPIRED"
  | "SIGNATURE_FUTURE_SKEW"
  | "REPLAY_DETECTED"
  | "ALGORITHM_NOT_ALLOWED"
  | "ALGORITHM_UNSUPPORTED"
  | "KEY_NOT_FOUND"
  | "KEY_REVOKED"
  | "KEY_EXPIRED"
  | "KEY_PURPOSE_MISMATCH"
  | "TENANT_MISMATCH"
  | "DOMAIN_SEPARATOR_MISSING"
  | "PAYLOAD_TOO_LARGE"
  | "HYBRID_SIGNATURE_INCOMPLETE"
  | "CANONICALIZATION_FAILED"
  | "ADAPTER_FAILURE";

export class SignatureError extends KernelError {
  public constructor(
    code: SignatureErrorCode,
    message: string,
    details?: Record<string, unknown>,
    cause?: unknown
  ) {
    super({
      code,
      message,
      statusCode: code === "SIGNATURE_INVALID" ? 401 : 400,
      ...(details ? { details: redactObject(details) } : {}),
      ...(cause !== undefined ? { cause } : {})
    });
    this.name = "SignatureError";
  }
}
