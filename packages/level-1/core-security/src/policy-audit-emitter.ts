// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import type { AbacEvaluationContext } from "./abac-context.js";
import type { RawPolicyEngineOutput } from "./policy-runtime.js";
import type { SecurityAuditSink } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface PolicyDecisionAuditRecord {
  readonly recordId: string;
  readonly tenantId: TenantId;
  readonly correlationId: string;
  readonly subjectId: string;
  readonly resourceId: string;
  readonly actionName: string;
  readonly allow: boolean;
  readonly matchedRuleIds: readonly string[];
  readonly bundleRevision?: number;
  readonly reason: string;
  readonly hlc: HlcStamp;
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
    bundleRevision?: number
  ): Promise<PolicyDecisionAuditRecord> {
    const hlc = this.#hlc.now();
    const recordId = `pol-${++this.#seq}-${hlc.physicalMs}-${hlc.logical}`;
    const record: PolicyDecisionAuditRecord = Object.freeze({
      recordId,
      tenantId: context.tenantId,
      correlationId: context.correlationId,
      subjectId: context.subject.subjectId,
      resourceId: context.resource.resourceId,
      actionName: context.action.name,
      allow: output.allow,
      matchedRuleIds: Object.freeze([...output.matchedRuleIds]),
      ...(bundleRevision !== undefined ? { bundleRevision } : {}),
      reason: output.reason,
      hlc,
    });

    await this.#sink.emit({
      eventId: recordId,
      tenantId: context.tenantId,
      actorId: context.subject.subjectId,
      action: `POLICY_EVAL:${context.action.name}`,
      outcome: output.allow ? "ALLOW" : "DENY",
      reason: output.reason,
      hlc,
      metadata: {
        correlationId: context.correlationId,
        resourceId: context.resource.resourceId,
        matchedRuleIds: record.matchedRuleIds,
        bundleRevision,
        executionMode: output.executionMode,
      },
    });

    return record;
  }
}
