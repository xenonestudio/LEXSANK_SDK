// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { HlcStamp } from "@lexsank/core-time";
import { KernelError } from "@lexsank/core-kernel";

export type SecurityAction =
  | "READ"
  | "WRITE"
  | "DELETE"
  | "EXECUTE"
  | "DELEGATE"
  | "KEY_ROTATE"
  | "SHRED"
  | "AUDIT_READ"
  | "POLICY_EVAL";

export interface CapabilityGrant {
  readonly grantId: string;
  readonly tenantId: string;
  readonly resourcePattern: string;
  readonly actions: readonly SecurityAction[];
  readonly expiresAtMs: number;
  readonly conditions?: Readonly<Record<string, string | number | boolean>>;
}

export interface AccessEvaluationRequest {
  readonly tenantId: string;
  readonly resource: string;
  readonly action: SecurityAction;
  readonly contextAttributes?: Readonly<Record<string, unknown>>;
}

export type SecurityErrorCode =
  | "INVALID_TENANT_ID"
  | "TENANT_MISMATCH"
  | "CONTEXT_EXPIRED"
  | "CONTEXT_REVOKED"
  | "SIGNATURE_INVALID"
  | "CAPABILITY_DENIED"
  | "ATTESTATION_REQUIRED"
  | "QUOTA_EXCEEDED"
  | "COMPARTMENT_NOT_FOUND"
  | "KEY_NOT_FOUND"
  | "KEY_STATE_INVALID"
  | "KEY_DESTROYED"
  | "ENVELOPE_INTEGRITY_FAILED"
  | "POLICY_BUNDLE_INVALID"
  | "POLICY_DENIED"
  | "TLS_POLICY_VIOLATION"
  | "MTLS_VERIFICATION_FAILED"
  | "CHANNEL_BINDING_MISMATCH"
  | "EXFILTRATION_DETECTED"
  | "AUDIT_CHAIN_BROKEN"
  | "RING_BUFFER_FULL"
  | "CRYPTO_UNAVAILABLE"
  | "INVALID_INPUT";

export class SecurityError extends KernelError {
  public readonly securityCode: SecurityErrorCode;

  constructor(
    securityCode: SecurityErrorCode,
    message: string,
    statusCode = 403,
    details?: Record<string, unknown>
  ) {
    super({
      code: securityCode,
      message,
      statusCode,
      ...(details !== undefined ? { details } : {}),
    });
    this.name = "SecurityError";
    this.securityCode = securityCode;
  }
}

export interface RevocationOracle {
  isRevoked(id: string, tenantId: string): Promise<boolean> | boolean;
}

export interface SecurityAuditEvent {
  readonly eventId: string;
  readonly tenantId: string;
  readonly actorId?: string;
  readonly action: string;
  readonly outcome: "ALLOW" | "DENY" | "ERROR" | "KILL";
  readonly reason: string;
  readonly hlc: HlcStamp;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SecurityAuditSink {
  emit(event: SecurityAuditEvent): Promise<void> | void;
}
