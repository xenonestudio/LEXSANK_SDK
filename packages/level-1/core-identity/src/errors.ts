// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError } from "@lexsank/core-kernel";

export type IdentityErrorCode =
  | "DID_INVALID_FORMAT"
  | "DID_RESOLUTION_FAILED"
  | "ATTESTATION_VERIFICATION_FAILED"
  | "CHALLENGE_EXPIRED"
  | "CHALLENGE_MISMATCH"
  | "NODE_AUTH_FAILED"
  | "SESSION_EXPIRED"
  | "SESSION_REVOKED"
  | "CREDENTIAL_REVOKED"
  | "INVALID_SIGNATURE"
  | "KEY_EXPIRED"
  | "UNSUPPORTED_ALGORITHM"
  | "RATE_LIMITED"
  | "ABORTED";

export class IdentityError extends KernelError {
  public constructor(
    code: IdentityErrorCode,
    message: string,
    statusCode = 400,
    details?: Readonly<Record<string, unknown>>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
    this.name = "IdentityError";
  }
}
