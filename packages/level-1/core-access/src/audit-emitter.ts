// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ClockProvider, IdGenerator } from "@lexsank/core-time";
import type { AccessAuditRecord, AccessAuditSinkPort, AccessDecision, AccessRequest } from "./contracts.js";
import { AccessError } from "./errors.js";

export interface EmitAccessAuditOptions {
  readonly request: AccessRequest;
  readonly decision: Omit<AccessDecision, "auditEventId">;
  readonly context: ExecutionContext;
  readonly clock: ClockProvider;
  readonly idGenerator: IdGenerator;
  readonly sink?: AccessAuditSinkPort;
  readonly computeHash?: boolean;
  readonly failClosedOnSinkError?: boolean;
}

export async function emitAccessAudit(
  options: EmitAccessAuditOptions
): Promise<Result<string, AccessError>> {
  const eventId = options.idGenerator.nextId("acc_aud");
  const safeBase = redactObject({
    eventId,
    tenantId: options.decision.tenantId,
    correlationId: options.context.correlationId,
    subjectId: options.request.subject.subjectId,
    action: options.request.action,
    resourceType: options.request.resource.resourceType,
    resourceId: options.request.resource.resourceId,
    effect: options.decision.effect,
    reason: options.decision.reason,
    matchedRuleIds: [...options.decision.matchedRuleIds],
    policyVersion: options.decision.policyVersion,
    evaluatedAtMs: options.decision.evaluatedAtMs
  });

  const payloadHashHex = options.computeHash
    ? await digestHex("SHA-256", canonicalJson(safeBase))
    : undefined;

  const record: AccessAuditRecord = {
    eventId,
    tenantId: options.decision.tenantId,
    correlationId: options.context.correlationId,
    subjectId: options.request.subject.subjectId,
    action: options.request.action,
    resourceType: options.request.resource.resourceType,
    resourceId: options.request.resource.resourceId,
    effect: options.decision.effect,
    reason: options.decision.reason,
    matchedRuleIds: options.decision.matchedRuleIds,
    policyVersion: options.decision.policyVersion,
    evaluatedAtMs: options.decision.evaluatedAtMs,
    ...(payloadHashHex !== undefined ? { payloadHashHex } : {})
  };

  if (options.sink) {
    const res = await options.sink.record(record, options.context);
    if (!res.ok && (options.failClosedOnSinkError ?? true)) {
      return err(new AccessError("AUDIT_EMIT_ERROR", res.error.message, 503));
    }
  }

  return ok(eventId);
}
