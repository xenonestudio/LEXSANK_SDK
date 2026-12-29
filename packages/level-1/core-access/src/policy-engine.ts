// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import { evaluateAllConditions } from "./abac-evaluator.js";
import { emitAccessAudit } from "./audit-emitter.js";
import type {
  AccessAuditSinkPort,
  AccessDecision,
  AccessEvaluator,
  AccessRequest,
  PolicyStorePort
} from "./contracts.js";
import { AccessDecisionCache } from "./decision-cache.js";
import { AccessError } from "./errors.js";
import { assertTenantIsolation } from "./tenant-guard.js";

export interface RealTimePolicyEngineOptions {
  readonly policyStore: PolicyStorePort;
  readonly auditSink?: AccessAuditSinkPort;
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
  readonly cacheMaxEntries?: number;
  readonly cacheTtlMs?: number;
  readonly computeAuditHash?: boolean;
  readonly failClosedOnAuditError?: boolean;
}

export class RealTimePolicyEngine implements AccessEvaluator {
  private readonly policyStore: PolicyStorePort;
  private readonly auditSink: AccessAuditSinkPort | undefined;
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly cache: AccessDecisionCache;
  private readonly computeAuditHash: boolean;
  private readonly failClosedOnAuditError: boolean;

  public constructor(options: RealTimePolicyEngineOptions) {
    this.policyStore = options.policyStore;
    this.auditSink = options.auditSink;
    this.clock = options.clock ?? new SystemClock();
    this.idGenerator = options.idGenerator ?? createIdGenerator(this.clock);
    this.cache = new AccessDecisionCache({
      maxEntries: options.cacheMaxEntries ?? 2048,
      ttlMs: options.cacheTtlMs ?? 30_000,
      clock: this.clock
    });
    this.computeAuditHash = options.computeAuditHash ?? true;
    this.failClosedOnAuditError = options.failClosedOnAuditError ?? true;
  }

  public invalidateTenant(tenantId: string): number {
    return this.cache.invalidateTenant(tenantId);
  }

  public async evaluate(
    request: AccessRequest,
    context: ExecutionContext
  ): Promise<Result<AccessDecision, AccessError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new AccessError("POLICY_EVALUATION_ABORTED", active.error.message, active.error.statusCode));
    }

    const tenantRes = assertTenantIsolation(request, context);
    if (!tenantRes.ok) {
      const evaluatedAtMs = this.clock.nowMs();
      await emitAccessAudit({
        request,
        decision: {
          effect: "DENY",
          reason: "TENANT_MISMATCH",
          tenantId: context.tenantId,
          matchedRuleIds: [],
          policyVersion: 0,
          evaluatedAtMs,
          cacheHit: false
        },
        context,
        clock: this.clock,
        idGenerator: this.idGenerator,
        ...(this.auditSink !== undefined ? { sink: this.auditSink } : {}),
        computeHash: this.computeAuditHash,
        failClosedOnSinkError: false
      });
      return tenantRes;
    }

    const tenantId = tenantRes.value;
    const policiesRes = await this.policyStore.getPoliciesForTenant(tenantId, context);
    if (!policiesRes.ok) {
      return err(new AccessError("POLICY_STORE_ERROR", policiesRes.error.message, 503));
    }

    const rules = policiesRes.value;
    const policyVersion = rules.reduce((max, r) => (r.version > max ? r.version : max), 0);
    const cached = this.cache.get(tenantId, policyVersion, request);
    if (cached) {
      return ok({ ...cached, cacheHit: true });
    }

    const nowMs = this.clock.nowMs();
    const subjectRoles = new Set(request.subject.roles);
    const resourceKey = `${request.resource.resourceType}:${request.resource.resourceId}`;
    const allowMatches: string[] = [];
    const denyMatches: string[] = [];

    for (const rule of rules) {
      if (!rule.enabled) continue;
      if (rule.tenantId !== tenantId) continue;
      if (rule.expiresAtMs !== undefined && nowMs >= rule.expiresAtMs) continue;
      if (rule.roles && rule.roles.length > 0 && !rule.roles.some((r) => subjectRoles.has(r))) {
        continue;
      }
      if (!matchesPattern(rule.actionPattern, request.action, ":")) continue;
      if (!matchesPattern(rule.resourcePattern, resourceKey, ":")) continue;
      if (!evaluateAllConditions(rule.conditions, request)) continue;

      if (rule.effect === "DENY") denyMatches.push(rule.id);
      else allowMatches.push(rule.id);
    }

    // Deny-overrides & fail-closed default
    let effect: "ALLOW" | "DENY" = "DENY";
    let reason = "NO_MATCHING_ALLOW_RULE";
    let matchedRuleIds: readonly string[] = [];

    if (denyMatches.length > 0) {
      effect = "DENY";
      reason = "EXPLICIT_DENY_RULE";
      matchedRuleIds = denyMatches;
    } else if (allowMatches.length > 0) {
      effect = "ALLOW";
      reason = "MATCHED_ALLOW_RULE";
      matchedRuleIds = allowMatches;
    }

    const baseDecision: Omit<AccessDecision, "auditEventId"> = {
      effect,
      reason,
      tenantId,
      matchedRuleIds,
      policyVersion,
      evaluatedAtMs: nowMs,
      cacheHit: false
    };

    const auditRes = await emitAccessAudit({
      request,
      decision: baseDecision,
      context,
      clock: this.clock,
      idGenerator: this.idGenerator,
      ...(this.auditSink !== undefined ? { sink: this.auditSink } : {}),
      computeHash: this.computeAuditHash,
      failClosedOnSinkError: this.failClosedOnAuditError
    });
    if (!auditRes.ok) return auditRes;

    const decision: AccessDecision = {
      ...baseDecision,
      auditEventId: auditRes.value
    };
    this.cache.set(tenantId, policyVersion, request, decision);
    return ok(decision);
  }
}
