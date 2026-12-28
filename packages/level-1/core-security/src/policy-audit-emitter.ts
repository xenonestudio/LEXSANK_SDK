// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-28

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import type { AbacEvaluationContext } from "./abac-context.js";
import type {
  PolicyExecutionMode,
  PolicyObligation,
  RawPolicyEngineOutput,
} from "./policy-runtime.js";
import type { SecurityAuditSink } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface PolicyDecisionAuditOptions {
  readonly eventType?: string;
  readonly cacheHit?: boolean;
  readonly traceId?: string;
  readonly spanId?: string;
}

export interface PolicyDecisionAuditRecord {
  readonly eventType: string;
  readonly recordId: string;
  readonly tenantId: TenantId;
  readonly correlationId: string;
  readonly subjectId: string;
  readonly resourceId: string;
  readonly actionName: string;
  readonly allow: boolean;
  readonly matchedRuleIds: readonly string[];
  readonly obligations: readonly PolicyObligation[];
  readonly policyMode: PolicyExecutionMode;
  readonly cacheHit: boolean;
  readonly evaluationDurationUs: number;
  readonly contextDigestHex: string;
  readonly recordDigestHex: string;
  readonly bundleRevision?: number;
  readonly traceId?: string;
  readonly spanId?: string;
  readonly reason: string;
  readonly hlc: HlcStamp;
}

function normalizeContextForDigest(context: AbacEvaluationContext): AbacEvaluationContext {
  return {
    tenantId: context.tenantId,
    correlationId: context.correlationId,
    subject: {
      ...context.subject,
      roles: [...new Set(context.subject.roles)].sort(),
    },
    resource: { ...context.resource },
    action: { ...context.action },
    environment: { ...context.environment },
  };
}

function freezeObligations(obligations: readonly PolicyObligation[]): readonly PolicyObligation[] {
  return Object.freeze(
    obligations.map((ob) =>
      Object.freeze({
        kind: ob.kind,
        parameters: Object.freeze({ ...ob.parameters }),
      })
    )
  );
}

export class PolicyDecisionAuditEmitter {
  readonly #sink: SecurityAuditSink;
  readonly #hlc: BoundedHlcClock;
  #seq = 0;

  constructor(nodeId: string, sink: SecurityAuditSink, clock?: ClockProvider) {
    this.#sink = sink;
    this.#hlc = new BoundedHlcClock(nodeId, clock);
  }

  public async emitDecision(
    context: AbacEvaluationContext,
    output: RawPolicyEngineOutput,
    bundleRevision?: number,
    options?: PolicyDecisionAuditOptions
  ): Promise<PolicyDecisionAuditRecord> {
    const hlc = this.#hlc.now();
    const recordId = `pol-${++this.#seq}-${hlc.physicalMs}-${hlc.logical}`;
    const eventType = options?.eventType ?? "POLICY_DECISION";
    const cacheHit = options?.cacheHit ?? false;
    const traceId = options?.traceId;
    const spanId = options?.spanId;
    const evaluationDurationUs = Number.isFinite(output.evaluationDurationUs)
      ? Math.max(0, output.evaluationDurationUs)
      : 0;

    const matchedRuleIds = Object.freeze([...output.matchedRuleIds]);
    const obligations = freezeObligations(output.obligations);
    const contextDigestHex = await digestHex(
      "SHA-256",
      canonicalJson(normalizeContextForDigest(context))
    );

    const unsignedRecord = Object.freeze({
      eventType,
      recordId,
      tenantId: context.tenantId,
      correlationId: context.correlationId,
      subjectId: context.subject.subjectId,
      resourceId: context.resource.resourceId,
      actionName: context.action.name,
      allow: output.allow,
      matchedRuleIds,
      obligations,
      policyMode: output.executionMode,
      cacheHit,
      evaluationDurationUs,
      contextDigestHex,
      ...(bundleRevision !== undefined ? { bundleRevision } : {}),
      ...(traceId !== undefined ? { traceId } : {}),
      ...(spanId !== undefined ? { spanId } : {}),
      reason: output.reason,
      hlc,
    });

    const recordDigestHex = await digestHex("SHA-256", canonicalJson(unsignedRecord));
    const record: PolicyDecisionAuditRecord = Object.freeze({
      ...unsignedRecord,
      recordDigestHex,
    });

    await this.#sink.emit({
      eventId: recordId,
      tenantId: context.tenantId,
      actorId: context.subject.subjectId,
      action: `POLICY_EVAL:${context.action.name}`,
      outcome: output.allow ? "ALLOW" : "DENY",
      reason: output.reason,
      hlc,
      metadata: Object.freeze({
        eventType,
        correlationId: context.correlationId,
        resourceId: context.resource.resourceId,
        matchedRuleIds,
        obligations,
        ...(bundleRevision !== undefined ? { bundleRevision } : {}),
        policyMode: output.executionMode,
        executionMode: output.executionMode,
        cacheHit,
        evaluationDurationUs,
        contextDigestHex,
        recordDigestHex,
        ...(traceId !== undefined ? { traceId } : {}),
        ...(spanId !== undefined ? { spanId } : {}),
      }),
    });

    return record;
  }
}
