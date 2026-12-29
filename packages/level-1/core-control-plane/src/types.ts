// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export type ManagedVendor = "mikrotik" | "ubiquiti";
export type DevicePlatform = "routeros_v7" | "routeros_v6" | "unifi_os" | "edgemax" | "airos";

export interface DeviceTarget {
  readonly tenantId: string;
  readonly deviceId: string;
  readonly vendor: ManagedVendor;
  readonly platform: DevicePlatform;
  readonly firmwareVersion: string;
  readonly capabilities: readonly string[];
}

export type ControlPlaneErrorCode =
  | "SCHEMA_INVALID"
  | "UNKNOWN_FIELD_REJECTED"
  | "UNSUPPORTED_CAPABILITY"
  | "VENDOR_GUARDRAIL_VIOLATION"
  | "LOCKOUT_RISK_DETECTED"
  | "INTEGRITY_MISMATCH"
  | "SIGNATURE_INVALID"
  | "STALE_ETAG"
  | "FENCING_TOKEN_EXPIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "AUTHORIZATION_DENIED"
  | "ROLLBACK_FAILED"
  | "DEVICE_UNREACHABLE"
  | "EXECUTION_ABORTED";

export class ControlPlaneError extends KernelError {
  public readonly retryable: boolean;
  public readonly redactedContext?: Record<string, unknown>;

  public constructor(
    code: ControlPlaneErrorCode,
    message: string,
    statusCode = 400,
    retryable = false,
    context?: Record<string, unknown>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(context ? { details: redactObject(context) } : {})
    });
    this.name = "ControlPlaneError";
    this.retryable = retryable;
    if (context) this.redactedContext = redactObject(context);
  }
}

export type ConfigResourceKind =
  | "interface"
  | "vlan"
  | "firewall_rule"
  | "nat_rule"
  | "route"
  | "dhcp_pool"
  | "wireless_ssid"
  | "qos_queue"
  | "system_identity"
  | "management_access";

export interface ConfigSection<TPayload = Record<string, unknown>> {
  readonly sectionId: string;
  readonly kind: ConfigResourceKind;
  readonly schemaVersion: string;
  readonly vendorScope: ManagedVendor | "common";
  readonly payload: TPayload;
}

export interface DesiredConfigEnvelope {
  readonly envelopeId: string;
  readonly tenantId: string;
  readonly deviceId: string;
  readonly revision: number;
  readonly etag: string;
  readonly createdAtHlc: string;
  readonly digestSha256Hex: string;
  readonly sections: readonly ConfigSection[];
}

export type MutationOperation = "create" | "update" | "delete" | "replace_section";

export interface MutationIntent {
  readonly intentId: string;
  readonly idempotencyKey: string;
  readonly tenantId: string;
  readonly actorId: string;
  readonly target: DeviceTarget;
  readonly expectedEtag: string;
  readonly fencingToken: number;
  readonly operation: MutationOperation;
  readonly kind: ConfigResourceKind;
  readonly resourceKey: string;
  readonly desiredPayload?: Record<string, unknown>;
  readonly dryRun: boolean;
  readonly expiresAtMs: number;
  readonly signatureHex: string;
  readonly reason: string;
}

export interface MutationStep {
  readonly stepId: string;
  readonly order: number;
  readonly operation: MutationOperation;
  readonly kind: ConfigResourceKind;
  readonly resourceKey: string;
  readonly beforeDigestHex: string;
  readonly afterDigestHex: string;
  readonly requiresSafeMode: boolean;
  readonly rollbackSupported: boolean;
}

export interface MutationPlan {
  readonly planId: string;
  readonly intentId: string;
  readonly deviceId: string;
  readonly planDigestHex: string;
  readonly steps: readonly MutationStep[];
  readonly estimatedRisk: "low" | "medium" | "high";
  readonly requiresTwoPhaseCommit: boolean;
}

export type MutationStatus =
  | "validated"
  | "dry_run_ok"
  | "applied"
  | "rolled_back"
  | "rejected_fail_closed"
  | "failed_partial";

export interface MutationReceipt {
  readonly receiptId: string;
  readonly intentId: string;
  readonly planId: string;
  readonly idempotencyKey: string;
  readonly status: MutationStatus;
  readonly previousEtag: string;
  readonly newEtag?: string;
  readonly completedAtHlc: string;
  readonly snapshotId?: string;
  readonly error?: ControlPlaneError;
}

export interface DeviceControlPort {
  readConfigSnapshot(
    target: DeviceTarget,
    ctx: ExecutionContext
  ): Promise<Result<DesiredConfigEnvelope, ControlPlaneError>>;
  verifyReachability(
    target: DeviceTarget,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly ok: true; readonly latencyMs: number }, ControlPlaneError>>;
  applyPlan(
    target: DeviceTarget,
    plan: MutationPlan,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly newEtag: string; readonly appliedStepIds: readonly string[] }, ControlPlaneError>>;
  rollbackToSnapshot(
    target: DeviceTarget,
    snapshotId: string,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly restoredEtag: string }, ControlPlaneError>>;
}

export interface ConfigSnapshotPort {
  saveSnapshot(envelope: DesiredConfigEnvelope, ctx: ExecutionContext): Promise<Result<string, ControlPlaneError>>;
}

export interface ControlAuditPort {
  record(receipt: MutationReceipt, ctx: ExecutionContext): Promise<Result<void, ControlPlaneError>>;
}
