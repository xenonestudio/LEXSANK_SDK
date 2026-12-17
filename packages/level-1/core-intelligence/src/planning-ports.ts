// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type {
  CritiqueVerdict,
  EpisodicLessonEntry,
  HierarchicalPlanNode,
  HierarchicalPlanTree,
  ReasoningObservation,
  ReasoningSessionState,
  ReasoningStepThought,
} from "./planning-contracts.js";
import type { IntelligenceWorkflowError } from "./workflow-contracts.js";

export interface DecompositionProposal {
  readonly subTasks: readonly Omit<
    HierarchicalPlanNode,
    "depth" | "status" | "attemptCount" | "outputDigestHex" | "failureReason"
  >[];
  readonly promptTokensUsed: number;
  readonly completionTokensUsed: number;
}

export interface DeliberationStepProposal {
  readonly hypothesis: string;
  readonly selectedActionKind: ReasoningStepThought["selectedActionKind"];
  readonly targetToolId?: string;
  readonly actionArguments?: Readonly<Record<string, unknown>>;
  readonly expectedObservation: string;
  readonly selfAssessedConfidence: number;
  readonly candidateAnswer?: unknown;
  readonly promptTokensUsed: number;
  readonly completionTokensUsed: number;
}

export interface DeliberationModelPort {
  decomposeCompoundTask(params: {
    readonly tenantId: string;
    readonly runId: string;
    readonly planEpoch: number;
    readonly rootGoal: string;
    readonly targetTask: HierarchicalPlanNode;
    readonly availableSlots: Readonly<Record<string, unknown>>;
    readonly episodicLessons: readonly EpisodicLessonEntry[];
    readonly maxChildren: number;
    readonly context: ExecutionContext;
  }): Promise<Result<DecompositionProposal, IntelligenceWorkflowError>>;

  proposeNextStep(params: {
    readonly session: ReasoningSessionState;
    readonly activeTask: HierarchicalPlanNode;
    readonly recentThoughts: readonly ReasoningStepThought[];
    readonly recentObservations: readonly ReasoningObservation[];
    readonly context: ExecutionContext;
  }): Promise<Result<DeliberationStepProposal, IntelligenceWorkflowError>>;

  proposeBeamCandidates?(params: {
    readonly session: ReasoningSessionState;
    readonly activeTask: HierarchicalPlanNode;
    readonly beamWidth: number;
    readonly context: ExecutionContext;
  }): Promise<Result<readonly DeliberationStepProposal[], IntelligenceWorkflowError>>;
}

export interface CritiqueVerifierPort {
  evaluateStepOrPlan(params: {
    readonly tenantId: string;
    readonly runId: string;
    readonly plan: HierarchicalPlanTree;
    readonly targetTask: HierarchicalPlanNode;
    readonly latestObservation?: ReasoningObservation;
    readonly candidateAnswer?: unknown;
    readonly blackboardSlots: Readonly<Record<string, unknown>>;
    readonly context: ExecutionContext;
  }): Promise<
    Result<
      Omit<CritiqueVerdict, "iteration" | "planEpoch" | "evaluatedAtHlc"> & {
        readonly promptTokensUsed: number;
        readonly completionTokensUsed: number;
      },
      IntelligenceWorkflowError
    >
  >;
}

export interface ActionExecutionPort {
  executePrimitiveAction(params: {
    readonly tenantId: string;
    readonly runId: string;
    readonly task: HierarchicalPlanNode;
    readonly resolvedArguments: Readonly<Record<string, unknown>>;
    readonly idempotencyKey: string;
    readonly context: ExecutionContext;
  }): Promise<
    Result<
      {
        readonly success: boolean;
        readonly summary: string;
        readonly outputSlots: Readonly<Record<string, unknown>>;
        readonly promptTokensUsed?: number;
        readonly completionTokensUsed?: number;
      },
      IntelligenceWorkflowError
    >
  >;
}

export interface PlanTelemetryAuditPort {
  emitPlanningEvent(sanitizedPayload: Readonly<Record<string, unknown>>): void;
}
