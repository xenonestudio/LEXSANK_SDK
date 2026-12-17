// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import type { HierarchicalPlannerEngine } from "./hierarchical-planner.js";
import type {
  EpisodicLessonEntry,
  HierarchicalPlanNode,
  HierarchicalPlanningBounds,
  HierarchicalPlanTree,
  ReasoningStepThought,
} from "./planning-contracts.js";
import { IntelligenceWorkflowError } from "./workflow-contracts.js";

export async function computeThoughtActionSignatureHex(
  activeTaskId: string,
  selectedActionKind: ReasoningStepThought["selectedActionKind"],
  targetToolId?: string,
  actionArguments?: Readonly<Record<string, unknown>>
): Promise<string> {
  return digestHex(
    "SHA-256",
    canonicalJson({ activeTaskId, selectedActionKind, targetToolId, actionArguments })
  );
}

export class ReasoningConvergenceGuard {
  public detectStagnation(
    candidateSignatureHex: string,
    recentThoughts: readonly ReasoningStepThought[],
    planEpoch: number,
    windowSize: number
  ): { stagnated: boolean; reason?: string } {
    const sameEpoch = recentThoughts.filter((t) => t.planEpoch === planEpoch);
    if (sameEpoch.length > 0 && sameEpoch[sameEpoch.length - 1]!.thoughtSignatureHex === candidateSignatureHex) {
      return { stagnated: true, reason: "IMMEDIATE_DUPLICATE_ACTION" };
    }
    const window = sameEpoch.slice(-Math.max(1, windowSize));
    const occurrences = window.filter((t) => t.thoughtSignatureHex === candidateSignatureHex).length;
    if (occurrences >= 2) {
      return { stagnated: true, reason: "OSCILLATORY_CYCLE_DETECTED" };
    }
    return { stagnated: false };
  }
}

export class IterativeSubtreeReplanner {
  readonly #planner: HierarchicalPlannerEngine;
  readonly #hlc: BoundedHlcClock;

  constructor(nodeId: string, planner: HierarchicalPlannerEngine, clock?: ClockProvider) {
    this.#planner = planner;
    this.#hlc = new BoundedHlcClock(nodeId, clock);
  }

  /**
   * Reparacion quirurgica conservadora: preserva todas las tareas COMPLETED
   * fuera del cono causal de failedTaskId y re-expande solo el sub-arbol afectado.
   */
  public async replanAffectedSubtree(params: {
    readonly currentPlan: HierarchicalPlanTree;
    readonly failedTaskId: string;
    readonly episodicLessons: readonly EpisodicLessonEntry[];
    readonly availableSlots: Readonly<Record<string, unknown>>;
    readonly bounds: HierarchicalPlanningBounds;
    readonly context: ExecutionContext;
  }): Promise<Result<HierarchicalPlanTree, IntelligenceWorkflowError>> {
    const nextEpoch = params.currentPlan.planEpoch + 1;
    if (nextEpoch > params.bounds.maxReplanCount) {
      return err(
        new IntelligenceWorkflowError(
          "PLAN_MAX_REPLANS_EXCEEDED",
          `Se alcanzo el limite de replanificaciones (${params.bounds.maxReplanCount}).`,
          429
        )
      );
    }

    const failedTask = params.currentPlan.tasks[params.failedTaskId];
    if (!failedTask) {
      return err(new IntelligenceWorkflowError("PLAN_TASK_NOT_FOUND", `Tarea ${params.failedTaskId} no existe.`, 404));
    }

    // Calcular cono causal dependiente (BFS sobre dependsOnTaskIds)
    const invalidated = new Set<string>([params.failedTaskId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const task of Object.values(params.currentPlan.tasks)) {
        if (invalidated.has(task.taskId)) continue;
        if (task.dependsOnTaskIds.some((d) => invalidated.has(d))) {
          invalidated.add(task.taskId);
          changed = true;
        }
      }
    }

    const nextTasks: Record<string, HierarchicalPlanNode> = {};
    for (const [id, task] of Object.entries(params.currentPlan.tasks)) {
      if (invalidated.has(id)) {
        nextTasks[id] = { ...task, status: "INVALIDATED" };
      } else {
        nextTasks[id] = { ...task };
      }
    }

    const scopeParentId = failedTask.parentTaskId ?? params.currentPlan.rootTaskId;
    const scopeParent = nextTasks[scopeParentId];
    if (scopeParent && scopeParent.kind === "COMPOUND") {
      nextTasks[scopeParentId] = { ...scopeParent, status: "READY" };
      const expandRes = await this.#planner.expandCompoundTasks({
        tenantId: params.currentPlan.tenantId,
        runId: params.currentPlan.runId,
        planEpoch: nextEpoch,
        rootGoal: params.currentPlan.rootGoal,
        tasks: nextTasks,
        availableSlots: params.availableSlots,
        episodicLessons: params.episodicLessons,
        bounds: params.bounds,
        context: params.context,
      });
      if (!expandRes.ok) return expandRes;
    }

    const planDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({ planId: params.currentPlan.planId, tasks: nextTasks, epoch: nextEpoch })
    );

    return ok({
      ...params.currentPlan,
      planEpoch: nextEpoch,
      tasks: nextTasks,
      updatedAtHlc: this.#hlc.now(),
      planDigestHex,
    });
  }
}
