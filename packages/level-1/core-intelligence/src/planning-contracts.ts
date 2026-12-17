// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { HlcStamp } from "@lexsank/core-time";
import type { MultimodalChannelKind } from "./workflow-contracts.js";

export type ReasoningStrategy =
  | "REACT_BOUNDED"
  | "PLAN_AND_EXECUTE"
  | "REFLEXION_CRITIQUE"
  | "TREE_OF_THOUGHTS_BOUNDED";

export type PlanTaskKind =
  | "COMPOUND"
  | "PRIMITIVE_TOOL"
  | "PRIMITIVE_REASONING"
  | "PRIMITIVE_MULTIMODAL"
  | "PRIMITIVE_HUMAN_GATE";

export type PlanTaskStatus =
  | "PENDING"
  | "READY"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "FAILED"
  | "INVALIDATED"
  | "SKIPPED";

export interface PlanTaskPrecondition {
  readonly requiredSlotKey: string;
  readonly predicate: "EXISTS" | "NOT_EMPTY" | "EQ" | "GTE";
  readonly expectedValue?: unknown;
}

export interface HierarchicalPlanNode {
  readonly taskId: string;
  readonly parentTaskId: string | null;
  readonly depth: number;
  readonly kind: PlanTaskKind;
  readonly title: string;
  readonly objective: string;
  readonly dependsOnTaskIds: readonly string[];
  readonly preconditions: readonly PlanTaskPrecondition[];
  readonly expectedOutputSlot: string;
  readonly toolId?: string;
  readonly toolArgumentsTemplate?: Readonly<Record<string, unknown>>;
  readonly requiredModalities?: readonly MultimodalChannelKind[];
  readonly requiresHumanApproval?: boolean;
  readonly estimatedPromptTokens: number;
  readonly estimatedLatencyMs: number;
  readonly status: PlanTaskStatus;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly outputDigestHex?: string;
  readonly failureReason?: string;
}

export interface HierarchicalPlanTree {
  readonly planId: string;
  readonly tenantId: string;
  readonly runId: string;
  readonly planEpoch: number;
  readonly strategy: ReasoningStrategy;
  readonly rootGoal: string;
  readonly rootTaskId: string;
  readonly tasks: Readonly<Record<string, HierarchicalPlanNode>>;
  readonly createdAtHlc: HlcStamp;
  readonly updatedAtHlc: HlcStamp;
  readonly planDigestHex: string;
}

export interface HierarchicalPlanningBounds {
  readonly maxHierarchyDepth: number;
  readonly maxChildrenPerNode: number;
  readonly maxTotalPlanTasks: number;
  readonly maxReplanCount: number;
  readonly maxReasoningIterations: number;
  readonly maxBeamWidth: number;
  readonly stagnationWindowSize: number;
  readonly minAcceptanceConfidence: number;
}

export interface ReasoningStepThought {
  readonly iteration: number;
  readonly planEpoch: number;
  readonly activeTaskId: string;
  readonly hypothesis: string;
  readonly selectedActionKind:
    | "INVOKE_TOOL"
    | "DECOMPOSE_TASK"
    | "SYNTHESIZE_ANSWER"
    | "REQUEST_REPLAN"
    | "ESCALATE_HUMAN";
  readonly targetToolId?: string;
  readonly actionArguments?: Readonly<Record<string, unknown>>;
  readonly expectedObservation: string;
  readonly selfAssessedConfidence: number;
  readonly thoughtSignatureHex: string;
  readonly recordedAtHlc: HlcStamp;
}

export interface ReasoningObservation {
  readonly iteration: number;
  readonly activeTaskId: string;
  readonly sourceKind: "TOOL_RESULT" | "SUBPLAN_RESULT" | "MULTIMODAL_BUNDLE" | "CRITIQUE_FEEDBACK" | "POLICY_BLOCK";
  readonly success: boolean;
  readonly summary: string;
  readonly structuredPayload: Readonly<Record<string, unknown>>;
  readonly payloadDigestHex: string;
  readonly observedAtHlc: HlcStamp;
}

export interface CritiqueVerdict {
  readonly iteration: number;
  readonly planEpoch: number;
  readonly targetTaskId: string;
  readonly passed: boolean;
  readonly score: number;
  readonly defects: readonly {
    readonly code: string;
    readonly severity: "MINOR" | "MAJOR" | "CRITICAL";
    readonly description: string;
    readonly affectedTaskId?: string;
  }[];
  readonly correctiveDirective?: string;
  readonly requiresSubtreeReplan: boolean;
  readonly evaluatedAtHlc: HlcStamp;
}

export interface EpisodicLessonEntry {
  readonly lessonId: string;
  readonly planEpoch: number;
  readonly iteration: number;
  readonly failedActionSignatureHex: string;
  readonly failureCategory:
    | "TOOL_ERROR"
    | "PRECONDITION_MISSING"
    | "CRITIQUE_REJECTED"
    | "STAGNATION_DETECTED"
    | "POLICY_DENIED";
  readonly lessonText: string;
  readonly createdAtHlc: HlcStamp;
}

export interface ReasoningSessionState {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly runId: string;
  readonly strategy: ReasoningStrategy;
  readonly bounds: HierarchicalPlanningBounds;
  readonly currentPlan: HierarchicalPlanTree;
  readonly thoughts: readonly ReasoningStepThought[];
  readonly observations: readonly ReasoningObservation[];
  readonly critiques: readonly CritiqueVerdict[];
  readonly episodicLessons: readonly EpisodicLessonEntry[];
  readonly blackboardSlots: Readonly<Record<string, unknown>>;
  readonly completedIterationCount: number;
  readonly replanCount: number;
  readonly promptTokensConsumed: number;
  readonly completionTokensConsumed: number;
  readonly status: "ACTIVE" | "CONVERGED" | "REPLANNING" | "ESCALATED" | "EXHAUSTED" | "ABORTED";
  readonly finalAnswer?: unknown;
  readonly finalConfidence?: number;
  readonly lastHlc: HlcStamp;
  readonly sessionDigestHex: string;
}
