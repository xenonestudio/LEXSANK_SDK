// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export type SubjectKind = "USER" | "SERVICE" | "AGENT" | "DEVICE";
export type DataClassification = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
export type NetworkZone = "ENCLAVE" | "PRIVATE_MESH" | "CORPORATE_VPN" | "PUBLIC_INTERNET";
export type ActionMutationMode = "READ_ONLY" | "APPEND" | "MUTATE" | "DESTRUCTIVE";

export interface AbacSubjectClaims {
  readonly subjectId: string;
  readonly tenantId: TenantId;
  readonly kind: SubjectKind;
  readonly roles: readonly string[];
  readonly mfaVerified: boolean;
  readonly clearance: DataClassification;
}

export interface AbacEnvironmentContext {
  readonly networkZone: NetworkZone;
  readonly timestampMs: number;
  readonly mtlsVerified: boolean;
  readonly geoCountryCode?: string;
}

export interface AbacResourceContext {
  readonly resourceId: string;
  readonly tenantId: TenantId;
  readonly resourceType: string;
  readonly classification: DataClassification;
  readonly ownerId?: string;
}

export interface AbacActionContext {
  readonly name: string;
  readonly mutationMode: ActionMutationMode;
}

export interface AbacEvaluationContext {
  readonly tenantId: TenantId;
  readonly correlationId: string;
  readonly subject: AbacSubjectClaims;
  readonly resource: AbacResourceContext;
  readonly action: AbacActionContext;
  readonly environment: AbacEnvironmentContext;
}

/**
 * Normaliza y valida pre-Rego que subject, resource y contexto pertenezcan exactamente al mismo tenantId.
 */
export function normalizeAbacContext(
  ctx: AbacEvaluationContext
): Result<AbacEvaluationContext, SecurityError> {
  if (ctx.subject.tenantId !== ctx.tenantId || ctx.resource.tenantId !== ctx.tenantId) {
    return err(
      new SecurityError(
        "TENANT_MISMATCH",
        "Inconsistencia de tenantId en el contexto ABAC antes de evaluar politicas.",
        403
      )
    );
  }
  return ok(
    Object.freeze({
      tenantId: ctx.tenantId,
      correlationId: ctx.correlationId,
      subject: Object.freeze({
        ...ctx.subject,
        roles: Object.freeze([...new Set(ctx.subject.roles)].sort()),
      }),
      resource: Object.freeze({ ...ctx.resource }),
      action: Object.freeze({ ...ctx.action }),
      environment: Object.freeze({ ...ctx.environment }),
    })
  );
}
