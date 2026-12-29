// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, KernelError, Result } from "@lexsank/core-kernel";
import type { AccessError } from "./errors.js";

export type AccessEffect = "ALLOW" | "DENY";

export type AccessAttrValue = string | number | boolean | readonly string[];

export interface AccessSubject {
  readonly subjectId: string;
  readonly tenantId: string;
  readonly roles: readonly string[];
  readonly attributes: Readonly<Record<string, AccessAttrValue>>;
}

export interface AccessResource {
  readonly resourceType: string;
  readonly resourceId: string;
  readonly tenantId: string;
  readonly attributes: Readonly<Record<string, AccessAttrValue>>;
}

export interface AccessRequest {
  readonly subject: AccessSubject;
  readonly action: string;
  readonly resource: AccessResource;
  readonly environment?: Readonly<Record<string, string | number | boolean>>;
}

export type PolicyOperator =
  | "EQ"
  | "NEQ"
  | "IN"
  | "NOT_IN"
  | "GTE"
  | "LTE"
  | "STARTS_WITH";

export interface PolicyCondition {
  readonly field: string;
  readonly operator: PolicyOperator;
  readonly value: string | number | boolean | readonly (string | number | boolean)[];
}

export interface PolicyRule {
  readonly id: string;
  readonly tenantId: string;
  readonly version: number;
  readonly effect: AccessEffect;
  readonly roles?: readonly string[];
  readonly actionPattern: string;
  readonly resourcePattern: string;
  readonly conditions?: readonly PolicyCondition[];
  readonly enabled: boolean;
  readonly expiresAtMs?: number;
}

export interface AccessDecision {
  readonly effect: AccessEffect;
  readonly reason: string;
  readonly tenantId: string;
  readonly matchedRuleIds: readonly string[];
  readonly policyVersion: number;
  readonly evaluatedAtMs: number;
  readonly cacheHit: boolean;
  readonly auditEventId: string;
}

export interface AccessAuditRecord {
  readonly eventId: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly subjectId: string;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly effect: AccessEffect;
  readonly reason: string;
  readonly matchedRuleIds: readonly string[];
  readonly policyVersion: number;
  readonly evaluatedAtMs: number;
  readonly payloadHashHex?: string;
}

export interface PolicyStorePort {
  getPoliciesForTenant(
    tenantId: string,
    context: ExecutionContext
  ): Promise<Result<readonly PolicyRule[], KernelError>>;
}

export interface AccessAuditSinkPort {
  record(
    entry: AccessAuditRecord,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
}

export interface AccessEvaluator {
  evaluate(
    request: AccessRequest,
    context: ExecutionContext
  ): Promise<Result<AccessDecision, AccessError>>;
  invalidateTenant(tenantId: string): number;
}
