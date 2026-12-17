// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result,
} from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import type {
  EpisodicLessonEntry,
  HierarchicalPlanNode,
  HierarchicalPlanningBounds,
  HierarchicalPlanTree,
  PlanTaskPrecondition,
  ReasoningStrategy,
} from "./planning-contracts.js";
import type { DeliberationModelPort } from "./planning-ports.js";
import {
  IntelligenceWorkflowError,
  type ExecutionBudgetSpec,
  type WorkflowEdgeSpec,
  type WorkflowGraphDefinition,
  type WorkflowNodeKind,
  type WorkflowNodeSpec,
} from "./workflow-contracts.js";

export interface ValidatedHierarchicalPlan {
  readonly plan: HierarchicalPlanTree;
  readonly topologicalPrimitiveOrder: readonly string[];
  readonly parallelWaves: readonly (readonly string[])[];
}

export function evaluatePrecondition(
  slots: Readonly<Record<string, unknown>>,
  pre: PlanTaskPrecondition
): boolean {
  const val = slots[pre.requiredSlotKey];
  switch (pre.predicate) {
    case "EXISTS":
      return val !== undefined && val !== null;
    case "NOT_EMPTY":
      if (val === undefined || val === null) return false;
      if (typeof val === "string" || Array.isArray(val)) return val.length > 0;
      if (typeof val === "object") return Object.keys(val as object).length > 0;
      return true;
    case "EQ":
      return val === pre.expectedValue;
    case "GTE":
      return typeof val === "number" && typeof pre.expectedValue === "number" && val >= pre.expectedValue;
    default:
      return false;
  }
}

export function validatePlanTree(
  plan: HierarchicalPlanTree,
  bounds: HierarchicalPlanningBounds,
  context: ExecutionContext
): Result<ValidatedHierarchicalPlan, IntelligenceWorkflowError> {
  if (plan.tenantId !== context.tenantId) {
    return err(new IntelligenceWorkflowError("PLAN_TENANT_MISMATCH", "Tenant del plan no coincide.", 403));
  }

  const allTasks = Object.values(plan.tasks);
  if (allTasks.length === 0 || !plan.tasks[plan.rootTaskId]) {
    return err(new IntelligenceWorkflowError("PLAN_MISSING_ROOT_TASK", "Falta nodo raiz en arbol HTN.", 422));
  }
  if (allTasks.length > bounds.maxTotalPlanTasks) {
    return err(new IntelligenceWorkflowError("PLAN_TASK_LIMIT_EXCEEDED", "Demasiadas tareas en arbol HTN.", 422));
  }

  const childrenCount = new Map<string, number>();
  for (const task of allTasks) {
    if (task.depth > bounds.maxHierarchyDepth) {
      return err(new IntelligenceWorkflowError("PLAN_MAX_DEPTH_EXCEEDED", `Profundidad excedida en ${task.taskId}.`, 422));
    }
    if (task.parentTaskId !== null) {
      if (!plan.tasks[task.parentTaskId]) {
        return err(new IntelligenceWorkflowError("PLAN_ORPHAN_TASK", `Padre inexistente para ${task.taskId}.`, 422));
      }
      const next = (childrenCount.get(task.parentTaskId) ?? 0) + 1;
      if (next > bounds.maxChildrenPerNode) {
        return err(new IntelligenceWorkflowError("PLAN_BRANCHING_FACTOR_EXCEEDED", "Excede maxChildrenPerNode.", 422));
      }
      childrenCount.set(task.parentTaskId, next);
    }
    for (const depId of task.dependsOnTaskIds) {
      if (!plan.tasks[depId]) {
        return err(new IntelligenceWorkflowError("PLAN_UNKNOWN_DEPENDENCY", `Dependencia desconocida ${depId}.`, 422));
      }
      if (depId === task.taskId) {
        return err(new IntelligenceWorkflowError("PLAN_SELF_DEPENDENCY", `Autodependencia en ${task.taskId}.`, 422));
      }
    }
  }

  const primitives = allTasks.filter((t) => t.kind !== "COMPOUND");
  const primitiveIds = new Set(primitives.map((t) => t.taskId));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const p of primitives) {
    const validDeps = p.dependsOnTaskIds.filter((d) => primitiveIds.has(d));
    inDegree.set(p.taskId, validDeps.length);
    for (const d of validDeps) {
      const list = dependents.get(d) ?? [];
      list.push(p.taskId);
      dependents.set(d, list);
    }
  }

  let currentWave = primitives.filter((p) => (inDegree.get(p.taskId) ?? 0) === 0).map((p) => p.taskId).sort();
  const topologicalOrder: string[] = [];
  const parallelWaves: string[][] = [];

  while (currentWave.length > 0) {
    parallelWaves.push(currentWave);
    topologicalOrder.push(...currentWave);
    const nextSet = new Set<string>();
    for (const taskId of currentWave) {
      for (const depId of dependents.get(taskId) ?? []) {
        const deg = (inDegree.get(depId) ?? 0) - 1;
        inDegree.set(depId, deg);
        if (deg === 0) nextSet.add(depId);
      }
    }
    currentWave = Array.from(nextSet).sort();
  }

  if (topologicalOrder.length !== primitives.length) {
    return err(new IntelligenceWorkflowError("PLAN_DEPENDENCY_CYCLE_DETECTED", "Ciclo en dependencias primitivas.", 422));
  }

  return ok({ plan, topologicalPrimitiveOrder: topologicalOrder, parallelWaves });
}

export class HierarchicalPlannerEngine {
  readonly #hlc: BoundedHlcClock;
  readonly #deliberationPort: DeliberationModelPort;

  constructor(nodeId: string, deliberationPort: DeliberationModelPort, clock?: ClockProvider) {
    this.#hlc = new BoundedHlcClock(nodeId, clock);
    this.#deliberationPort = deliberationPort;
  }

  public async createInitialPlan(params: {
    readonly planId: string;
    readonly runId: string;
    readonly strategy: ReasoningStrategy;
    readonly rootGoal: string;
    readonly initialSlots: Readonly<Record<string, unknown>>;
    readonly bounds: HierarchicalPlanningBounds;
    readonly context: ExecutionContext;
  }): Promise<Result<{ readonly plan: HierarchicalPlanTree; readonly tokensUsed: { prompt: number; completion: number } }, IntelligenceWorkflowError>> {
    if (!assertActiveContext(params.context).ok) {
      return err(new IntelligenceWorkflowError("PLAN_CONTEXT_ABORTED", "Contexto abortado.", 499));
    }

    const nowHlc = this.#hlc.now();
    const rootTaskId = "task_root";
    const tasks: Record<string, HierarchicalPlanNode> = {
      [rootTaskId]: {
        taskId: rootTaskId,
        parentTaskId: null,
        depth: 0,
        kind: params.strategy === "REACT_BOUNDED" ? "PRIMITIVE_REASONING" : "COMPOUND",
        title: "Objetivo Principal",
        objective: params.rootGoal,
        dependsOnTaskIds: [],
        preconditions: [],
        expectedOutputSlot: "final_goal_output",
        estimatedPromptTokens: 512,
        estimatedLatencyMs: 2000,
        status: "READY",
        attemptCount: 0,
        maxAttempts: 2,
      },
    };

    let promptTokens = 0;
    let completionTokens = 0;

    if (params.strategy !== "REACT_BOUNDED") {
      const expandRes = await this.expandCompoundTasks({
        tenantId: params.context.tenantId,
        runId: params.runId,
        planEpoch: 0,
        rootGoal: params.rootGoal,
        tasks,
        availableSlots: params.initialSlots,
        episodicLessons: [],
        bounds: params.bounds,
        context: params.context,
      });
      if (!expandRes.ok) return expandRes;
      promptTokens += expandRes.value.promptTokens;
      completionTokens += expandRes.value.completionTokens;
    }

    const planDigestHex = await digestHex("SHA-256", canonicalJson({ planId: params.planId, tasks, epoch: 0 }));
    const plan: HierarchicalPlanTree = {
      planId: params.planId,
      tenantId: params.context.tenantId,
      runId: params.runId,
      planEpoch: 0,
      strategy: params.strategy,
      rootGoal: params.rootGoal,
      rootTaskId,
      tasks,
      createdAtHlc: nowHlc,
      updatedAtHlc: this.#hlc.now(),
      planDigestHex,
    };

    const validRes = validatePlanTree(plan, params.bounds, params.context);
    if (!validRes.ok) return validRes;
    return ok({ plan, tokensUsed: { prompt: promptTokens, completion: completionTokens } });
  }

  public async expandCompoundTasks(params: {
    readonly tenantId: string;
    readonly runId: string;
    readonly planEpoch: number;
    readonly rootGoal: string;
    readonly tasks: Record<string, HierarchicalPlanNode>;
    readonly availableSlots: Readonly<Record<string, unknown>>;
    readonly episodicLessons: readonly EpisodicLessonEntry[];
    readonly bounds: HierarchicalPlanningBounds;
    readonly context: ExecutionContext;
  }): Promise<Result<{ readonly promptTokens: number; readonly completionTokens: number }, IntelligenceWorkflowError>> {
    let promptTokens = 0;
    let completionTokens = 0;

    let pending = Object.values(params.tasks)
      .filter((t) => t.kind === "COMPOUND" && (t.status === "PENDING" || t.status === "READY"))
      .map((t) => t.taskId);

    while (pending.length > 0) {
      const next: string[] = [];
      for (const compoundId of pending) {
        if (!assertActiveContext(params.context).ok) {
          return err(new IntelligenceWorkflowError("PLAN_EXPANSION_ABORTED", "Expansion HTN cancelada.", 499));
        }
        const compound = params.tasks[compoundId];
        if (!compound) continue;
        if (compound.depth >= params.bounds.maxHierarchyDepth) {
          return err(new IntelligenceWorkflowError("PLAN_MAX_DEPTH_REACHED_ON_COMPOUND", "Profundidad maxima alcanzada.", 422));
        }

        const decomp = await this.#deliberationPort.decomposeCompoundTask({
          tenantId: params.tenantId,
          runId: params.runId,
          planEpoch: params.planEpoch,
          rootGoal: params.rootGoal,
          targetTask: compound,
          availableSlots: params.availableSlots,
          episodicLessons: params.episodicLessons,
          maxChildren: params.bounds.maxChildrenPerNode,
          context: params.context,
        });
        if (!decomp.ok) return decomp;

        promptTokens += decomp.value.promptTokensUsed;
        completionTokens += decomp.value.completionTokensUsed;

        const children = decomp.value.subTasks;
        if (children.length === 0 || children.length > params.bounds.maxChildrenPerNode) {
          return err(new IntelligenceWorkflowError("PLAN_INVALID_DECOMPOSITION_CARDINALITY", "Cardinalidad invalida.", 422));
        }
        if (Object.keys(params.tasks).length + children.length > params.bounds.maxTotalPlanTasks) {
          return err(new IntelligenceWorkflowError("PLAN_TOTAL_TASK_BUDGET_EXCEEDED", "Limite de tareas superado.", 422));
        }

        for (const c of children) {
          const childNode: HierarchicalPlanNode = {
            ...c,
            parentTaskId: compoundId,
            depth: compound.depth + 1,
            status: c.dependsOnTaskIds.length === 0 ? "READY" : "PENDING",
            attemptCount: 0,
          };
          params.tasks[childNode.taskId] = childNode;
          if (childNode.kind === "COMPOUND") next.push(childNode.taskId);
        }
        params.tasks[compoundId] = { ...compound, status: "IN_PROGRESS" };
      }
      pending = next;
    }

    return ok({ promptTokens, completionTokens });
  }

  public compilePlanToWorkflowGraph(
    validated: ValidatedHierarchicalPlan,
    budget: ExecutionBudgetSpec
  ): WorkflowGraphDefinition {
    const nodes: Record<string, WorkflowNodeSpec> = {
      entry: { nodeId: "entry", kind: "ENTRY", label: `HTN Entry (Epoch ${validated.plan.planEpoch})`, timeoutMs: 1000 },
      terminal_ok: { nodeId: "terminal_ok", kind: "TERMINAL", label: "HTN Plan Completed", timeoutMs: 1000 },
    };
    const edges: WorkflowEdgeSpec[] = [];
    let prevAnchor = "entry";

    validated.parallelWaves.forEach((waveIds, idx) => {
      if (waveIds.length === 1) {
        const task = validated.plan.tasks[waveIds[0]!]!;
        const nodeId = `htn_${task.taskId}`;
        nodes[nodeId] = this.#mapNode(task, nodeId);
        edges.push({ edgeId: `e_${prevAnchor}_${nodeId}`, fromNodeId: prevAnchor, toNodeId: nodeId, priority: 1, conditions: [] });
        prevAnchor = nodeId;
      } else {
        const fanOutId = `wave_${idx}_fanout`;
        const joinId = `wave_${idx}_join`;
        nodes[fanOutId] = { nodeId: fanOutId, kind: "PARALLEL_FAN_OUT", label: `Wave ${idx} Fan-Out`, timeoutMs: 2000 };
        nodes[joinId] = { nodeId: joinId, kind: "PARALLEL_JOIN", label: `Wave ${idx} Join`, timeoutMs: 30000, joinPolicy: "ALL_REQUIRED" };
        edges.push({ edgeId: `e_${prevAnchor}_${fanOutId}`, fromNodeId: prevAnchor, toNodeId: fanOutId, priority: 1, conditions: [] });
        waveIds.forEach((tid, bIdx) => {
          const task = validated.plan.tasks[tid]!;
          const nodeId = `htn_${tid}`;
          nodes[nodeId] = this.#mapNode(task, nodeId);
          edges.push({ edgeId: `e_${fanOutId}_${nodeId}`, fromNodeId: fanOutId, toNodeId: nodeId, priority: bIdx + 1, conditions: [] });
          edges.push({ edgeId: `e_${nodeId}_${joinId}`, fromNodeId: nodeId, toNodeId: joinId, priority: 1, conditions: [] });
        });
        prevAnchor = joinId;
      }
    });

    edges.push({ edgeId: `e_${prevAnchor}_terminal`, fromNodeId: prevAnchor, toNodeId: "terminal_ok", priority: 1, conditions: [] });
    return {
      graphId: `compiled_${validated.plan.planId}_e${validated.plan.planEpoch}`,
      version: `0.2.0-e${validated.plan.planEpoch}`,
      tenantId: validated.plan.tenantId,
      entryNodeId: "entry",
      nodes,
      edges,
      budget,
    };
  }

  #mapNode(task: HierarchicalPlanNode, nodeId: string): WorkflowNodeSpec {
    let kind: WorkflowNodeKind = "REASONING_STEP";
    if (task.kind === "PRIMITIVE_TOOL") kind = "TOOL_EXECUTION";
    else if (task.kind === "PRIMITIVE_MULTIMODAL") kind = "MULTIMODAL_FUSION";
    else if (task.kind === "PRIMITIVE_HUMAN_GATE") kind = "HUMAN_APPROVAL_GATE";
    return {
      nodeId,
      kind,
      label: task.title,
      timeoutMs: Math.max(2000, task.estimatedLatencyMs * 2),
      retryPolicy: { maxAttempts: Math.max(1, task.maxAttempts), baseDelayMs: 250, maxDelayMs: 4000 },
      ...(task.requiredModalities !== undefined ? { requiredModalities: task.requiredModalities } : {}),
      ...(task.toolId !== undefined ? { toolId: task.toolId } : {}),
      requiresSecurityApproval: task.requiresHumanApproval ?? task.kind === "PRIMITIVE_TOOL",
      idempotent: true,
    };
  }
}
