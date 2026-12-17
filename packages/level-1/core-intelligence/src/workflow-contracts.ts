// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { KernelError } from "@lexsank/core-kernel";
import type { HlcStamp } from "@lexsank/core-time";

export type WorkflowNodeKind =
  | "ENTRY"
  | "REASONING_STEP"
  | "MULTIMODAL_FUSION"
  | "TOOL_EXECUTION"
  | "POLICY_CHECK"
  | "ROUTER_SWITCH"
  | "PARALLEL_FAN_OUT"
  | "PARALLEL_JOIN"
  | "VERIFIER_GATE"
  | "HUMAN_APPROVAL_GATE"
  | "TERMINAL";

export type JoinSynchronizationPolicy =
  | "ALL_REQUIRED"
  | "ALL_SETTLED"
  | "QUORUM_K"
  | "FIRST_VALID_RACE";

export type WorkflowTerminalStatus =
  | "COMPLETED"
  | "FAILED"
  | "ABORTED"
  | "BUDGET_EXHAUSTED"
  | "POLICY_DENIED"
  | "SUSPENDED_FOR_INPUT";

export type MultimodalChannelKind = "TEXT" | "AUDIO" | "VIDEO" | "IMAGE" | "EMBEDDING";

export interface ExecutionBudgetSpec {
  readonly maxTotalSteps: number;
  readonly maxWallTimeMs: number;
  readonly maxNodeRevisits: number;
  readonly maxConcurrentBranches: number;
  readonly maxPromptTokens: number;
  readonly maxCompletionTokens: number;
  readonly maxMultimodalBytes: number;
}

export interface WorkflowEdgeCondition {
  readonly fieldPath: string;
  readonly operator: "EQ" | "NEQ" | "GT" | "GTE" | "LT" | "LTE" | "EXISTS" | "IN";
  readonly expectedValue?: unknown;
}

export interface WorkflowEdgeSpec {
  readonly edgeId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly priority: number;
  readonly isBackEdge?: boolean;
  readonly maxTraversals?: number;
  readonly conditions: readonly WorkflowEdgeCondition[];
}

export interface WorkflowNodeSpec {
  readonly nodeId: string;
  readonly kind: WorkflowNodeKind;
  readonly label: string;
  readonly timeoutMs: number;
  readonly retryPolicy?: {
    readonly maxAttempts: number;
    readonly baseDelayMs: number;
    readonly maxDelayMs: number;
  };
  readonly joinPolicy?: JoinSynchronizationPolicy;
  readonly quorumCount?: number;
  readonly requiredModalities?: readonly MultimodalChannelKind[];
  readonly toolId?: string;
  readonly requiresSecurityApproval?: boolean;
  readonly idempotent?: boolean;
}

export interface WorkflowGraphDefinition {
  readonly graphId: string;
  readonly version: string;
  readonly tenantId: string;
  readonly entryNodeId: string;
  readonly nodes: Readonly<Record<string, WorkflowNodeSpec>>;
  readonly edges: readonly WorkflowEdgeSpec[];
  readonly budget: ExecutionBudgetSpec;
}

export interface WorkflowStepRecord {
  readonly stepIndex: number;
  readonly runId: string;
  readonly tenantId: string;
  readonly nodeId: string;
  readonly branchId: string;
  readonly attempt: number;
  readonly startedAtHlc: HlcStamp;
  readonly completedAtHlc: HlcStamp;
  readonly inputDigestHex: string;
  readonly outputDigestHex: string;
  readonly promptTokensUsed: number;
  readonly completionTokensUsed: number;
  readonly multimodalBytesProcessed: number;
  readonly status: "OK" | "RETRYABLE_ERR" | "FATAL_ERR" | "SKIPPED";
  readonly errorCode?: string;
}

export interface WorkflowBlackboardState {
  readonly runId: string;
  readonly tenantId: string;
  readonly graphId: string;
  readonly graphVersion: string;
  readonly status: "RUNNING" | WorkflowTerminalStatus;
  readonly activeNodeIds: readonly string[];
  readonly slots: Readonly<Record<string, unknown>>;
  readonly nodeVisitCounts: Readonly<Record<string, number>>;
  readonly edgeTraversalCounts: Readonly<Record<string, number>>;
  readonly history: readonly WorkflowStepRecord[];
  readonly lastHlc: HlcStamp;
  readonly stateDigestHex: string;
}

export function compareHlcStamps(a: HlcStamp, b: HlcStamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs - b.physicalMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

export class IntelligenceWorkflowError extends KernelError {
  constructor(
    code: string,
    message: string,
    statusCode = 422,
    details?: Record<string, unknown>
  ) {
    super({ code, message, statusCode, ...(details !== undefined ? { details } : {}) });
    this.name = "IntelligenceWorkflowError";
  }
}
