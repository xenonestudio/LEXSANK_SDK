// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject, scanAndRedactString } from "@lexsank/core-canonical";

export type SshErrorCode =
  | "SSH_INVALID_CONFIG"
  | "SSH_ABORTED"
  | "SSH_TIMEOUT"
  | "SSH_BANNER_INVALID"
  | "SSH_ALGO_NEGOTIATION_FAILED"
  | "SSH_HOST_KEY_UNTRUSTED"
  | "SSH_HOST_KEY_MISMATCH"
  | "SSH_AUTH_FAILED"
  | "SSH_AUTH_RATE_LIMITED"
  | "SSH_CERT_EXPIRED"
  | "SSH_CERT_NOT_YET_VALID"
  | "SSH_CERT_PRINCIPAL_MISMATCH"
  | "SSH_CERT_CRITICAL_OPTION_UNSUPPORTED"
  | "SSH_CERT_CA_UNTRUSTED"
  | "SSH_CERT_REVOKED"
  | "SSH_INVALID_STATE"
  | "SSH_CHANNEL_LIMIT_EXCEEDED"
  | "SSH_CHANNEL_WINDOW_EXHAUSTED"
  | "SSH_CHANNEL_CLOSED"
  | "SSH_FORWARD_POLICY_DENIED"
  | "SSH_FORWARD_BIND_FAILED"
  | "SSH_FORWARD_LIMIT_EXCEEDED"
  | "SSH_REKEY_REQUIRED"
  | "SSH_REKEY_FAILED"
  | "SSH_TRANSPORT_ERROR"
  | "SSH_PROTOCOL_VIOLATION"
  | "SSH_DISPOSED";

export interface SshError {
  readonly code: SshErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createSshError(
  code: SshErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>
): SshError {
  const safeMessage = scanAndRedactString(message);
  if (details === undefined) return { code, message: safeMessage };
  return {
    code,
    message: safeMessage,
    details: redactObject(details as Record<string, unknown>) as Readonly<Record<string, unknown>>
  };
}
