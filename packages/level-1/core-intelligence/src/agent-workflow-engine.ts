// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result,
} from "@lexsank/core-kernel";
import { BoundedHlcClock, SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { MultimodalExecutionController } from "./multimodal-controller.js";
import { validateWorkflowTopology } from "./topology-validator.js";
import {
  IntelligenceWorkflowError,
  type WorkflowBlackboardState,
  type WorkflowEdgeCondition,
  type WorkflowEdgeSpec,
  type WorkflowGraphDefinition,
  type WorkflowNodeSpec,
  type WorkflowStepRecord,
  type WorkflowTerminalStatus,
} from "./workflow-contracts.js";

export interface NodeExecutionOutcome {
  readonly outputSlots: Readonly<Record<string, unknown>>;
  readonly promptTokensUsed?: number;
  readonly completionTokensUsed?: number;
  readonly multimodalBytesProcessed?: number;
  readonly suspendForHumanInput?: boolean;
}

export interface IntelligenceExecutionPorts {
  readonly securityGate: {
    authorizeNodeExecution(input: {
      readonly tenantId: string;
      readonly runId: string;
      readonly node: WorkflowNodeSpec;
      readonly canonicalInput: string;
      readonly context: ExecutionContext;
    }): Promise<Result<{ allowed: boolean; denialReason?: string }, IntelligenceWorkflowError>>;
  };
  readonly nodeExecutor: {
    executeNode(input: {
      readonly tenantId: string;
      readonly runId: string;
      readonly node: WorkflowNodeSpec;
      readonly branchId: string;
      readonly blackboardSlots: Readonly<Record<string, unknown>>;
      readonly multimodalController: MultimodalExecutionController;
      readonly idempotencyKey: string;
      readonly context: ExecutionContext;
    }): Promise<Result<NodeExecutionOutcome, IntelligenceWorkflowError>>;
  };
  readonly checkpointStore?: {
    saveCheckpoint(state: WorkflowBlackboardState, context: ExecutionContext): Promise<Result<void, IntelligenceWorkflowError>>;
  };
  readonly telemetrySink?: {
    emitStepEvent(event: Readonly<Record<string, unknown>>): void;
  };
}

function resolvePath(root: Readonly<Record<string, unknown>>, fieldPath: string): unknown {
  let curr: unknown = root;
  for (const part of fieldPath.split(".")) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
    if (curr === null || curr === undefined || typeof curr !== "object") return undefined;
    if (!Object.hasOwn(curr, part)) return undefined;
    curr = (curr as Record<string, unknown>)[part];
  }
  return curr;
}

function evaluateCondition(slots: Readonly<Record<string, unknown>>, cond: WorkflowEdgeCondition): boolean {
  const actual = resolvePath(slots, cond.fieldPath);
  switch (cond.operator) {
    case "EXISTS":
      return actual !== undefined && actual !== null;
    case "EQ":
      return actual === cond.expectedValue;
    case "NEQ":
      return actual !== cond.expectedValue;
    case "GT":
      return typeof actual === "number" && typeof cond.expectedValue === "number" && actual > cond.expectedValue;
    case "GTE":
      return typeof actual === "number" && typeof cond.expectedValue === "number" && actual >= cond.expectedValue;
    case "LT":
      return typeof actual === "number" && typeof cond.expectedValue === "number" && actual < cond.expectedValue;
    case "LTE":
      return typeof actual === "number" && typeof cond.expectedValue === "number" && actual <= cond.expectedValue;
    case "IN":
      return Array.isArray(cond.expectedValue) && cond.expectedValue.includes(actual);
    default:
      return false;
  }
}

function edgeMatches(slots: Readonly<Record<string, unknown>>, edge: WorkflowEdgeSpec): boolean {
  return edge.conditions.every((c) => evaluateCondition(slots, c));
}

export class AgentWorkflowEngine {
  readonly #clock: ClockProvider;
  readonly #hlc: BoundedHlcClock;
  readonly #ports: IntelligenceExecutionPorts;

  constructor(nodeId: string, ports: IntelligenceExecutionPorts, clock?: ClockProvider) {
    this.#clock = clock ?? new SystemClock();
    this.#hlc = new BoundedHlcClock(nodeId, this.#clock);
    this.#ports = ports;
  }

  public async runWorkflow(
    graph: WorkflowGraphDefinition,
    runId: string,
    initialSlots: Readonly<Record<string, unknown>>,
    multimodalController: MultimodalExecutionController,
    context: ExecutionContext,
    resumedState?: WorkflowBlackboardState
  ): Promise<Result<WorkflowBlackboardState, IntelligenceWorkflowError>> {
    const activeCheck = assertActiveContext(context);
    if (!activeCheck.ok) {
      return err(new IntelligenceWorkflowError("WORKFLOW_CONTEXT_ABORTED", "Contexto abortado.", 499));
    }

    const topologyRes = validateWorkflowTopology(graph, context);
    if (!topologyRes.ok) return topologyRes;
    const topology = topologyRes.value;

    if (resumedState) {
      if (
        resumedState.tenantId !== context.tenantId ||
        resumedState.tenantId !== graph.tenantId ||
        resumedState.graphId !== graph.graphId ||
        resumedState.graphVersion !== graph.version
      ) {
        return err(
          new IntelligenceWorkflowError(
            "WORKFLOW_RESUME_MISMATCH",
            "El estado reanudado no corresponde al tenant, grafo o version solicitada.",
            403
          )
        );
      }
      for (const nid of resumedState.activeNodeIds) {
        if (!Object.hasOwn(graph.nodes, nid)) {
          return err(
            new IntelligenceWorkflowError(
              "WORKFLOW_RESUME_INVALID_NODE",
              `El estado reanudado referencia un nodo inexistente: ${nid}.`,
              400
            )
          );
        }
      }
    }

    const wallStartMs = this.#clock.nowMs();
    let slots: Record<string, unknown> = resumedState ? { ...resumedState.slots } : { ...initialSlots };
    const nodeVisits: Record<string, number> = resumedState ? { ...resumedState.nodeVisitCounts } : {};
    const edgeTraversals: Record<string, number> = resumedState ? { ...resumedState.edgeTraversalCounts } : {};
    const history: WorkflowStepRecord[] = resumedState ? [...resumedState.history] : [];

    let totalPromptTokens = history.reduce((acc, h) => acc + h.promptTokensUsed, 0);
    let totalCompletionTokens = history.reduce((acc, h) => acc + h.completionTokensUsed, 0);
    let totalMultimodalBytes = history.reduce((acc, h) => acc + h.multimodalBytesProcessed, 0);

    let frontier: Array<{ nodeId: string; branchId: string }> = resumedState
      ? resumedState.activeNodeIds.map((nodeId, idx) => ({ nodeId, branchId: `resume_${idx}` }))
      : [{ nodeId: graph.entryNodeId, branchId: "main" }];

    let terminalStatus: WorkflowTerminalStatus | null = null;

    while (frontier.length > 0 && terminalStatus === null) {
      if (!assertActiveContext(context).ok) {
        terminalStatus = "ABORTED";
        break;
      }
      if (this.#clock.nowMs() - wallStartMs > graph.budget.maxWallTimeMs || history.length >= graph.budget.maxTotalSteps) {
        terminalStatus = "BUDGET_EXHAUSTED";
        break;
      }
      if (frontier.length > graph.budget.maxConcurrentBranches) {
        return err(
          new IntelligenceWorkflowError("WORKFLOW_CONCURRENCY_BUDGET_EXCEEDED", "Ramas activas exceden presupuesto.", 429)
        );
      }

      const nextFrontier: Array<{ nodeId: string; branchId: string }> = [];
      const batch = await Promise.all(
        frontier.map(async (item) => {
          const node = graph.nodes[item.nodeId]!;
          const visits = (nodeVisits[node.nodeId] ?? 0) + 1;
          if (visits > graph.budget.maxNodeRevisits + 1) {
            return err(new IntelligenceWorkflowError("WORKFLOW_NODE_REVISIT_EXCEEDED", `Nodo ${node.nodeId} excedio revisitas.`, 429));
          }
          nodeVisits[node.nodeId] = visits;

          const startedHlc = this.#hlc.now();
          const canonicalIn = canonicalJson({ nodeId: node.nodeId, branchId: item.branchId, slots });
          const inputDigestHex = await digestHex("SHA-256", canonicalIn);

          if (node.requiresSecurityApproval || node.kind === "POLICY_CHECK" || node.kind === "TOOL_EXECUTION") {
            const authRes = await this.#ports.securityGate.authorizeNodeExecution({
              tenantId: graph.tenantId,
              runId,
              node,
              canonicalInput: canonicalIn,
              context,
            });
            if (!authRes.ok) return authRes;
            if (!authRes.value.allowed) {
              return ok({ item, node, startedHlc, inputDigestHex, policyDenied: true as const });
            }
          }

          if (node.kind === "TERMINAL") {
            return ok({ item, node, startedHlc, inputDigestHex, terminalReached: true as const });
          }

          const idempotencyKey = `${graph.tenantId}:${runId}:${node.nodeId}:${inputDigestHex.slice(0, 32)}`;
          const execRes = await this.#ports.nodeExecutor.executeNode({
            tenantId: graph.tenantId,
            runId,
            node,
            branchId: item.branchId,
            blackboardSlots: slots,
            multimodalController,
            idempotencyKey,
            context,
          });
          if (!execRes.ok) return execRes;
          return ok({ item, node, startedHlc, inputDigestHex, outcome: execRes.value });
        })
      );

      for (const res of batch) {
        if (!res.ok) return res;
        const val = res.value;
        const completedHlc = this.#hlc.now();

        if ("policyDenied" in val) {
          terminalStatus = "POLICY_DENIED";
          break;
        }
        if ("terminalReached" in val) {
          history.push({
            stepIndex: history.length,
            runId,
            tenantId: graph.tenantId,
            nodeId: val.node.nodeId,
            branchId: val.item.branchId,
            attempt: 1,
            startedAtHlc: val.startedHlc,
            completedAtHlc: completedHlc,
            inputDigestHex: val.inputDigestHex,
            outputDigestHex: val.inputDigestHex,
            promptTokensUsed: 0,
            completionTokensUsed: 0,
            multimodalBytesProcessed: 0,
            status: "OK",
          });
          terminalStatus = "COMPLETED";
          continue;
        }

        const out = val.outcome;
        slots = { ...slots, ...out.outputSlots };
        const pTok = out.promptTokensUsed ?? 0;
        const cTok = out.completionTokensUsed ?? 0;
        const mBytes = out.multimodalBytesProcessed ?? 0;
        totalPromptTokens += pTok;
        totalCompletionTokens += cTok;
        totalMultimodalBytes += mBytes;

        const outputDigestHex = await digestHex("SHA-256", canonicalJson(out.outputSlots));
        history.push({
          stepIndex: history.length,
          runId,
          tenantId: graph.tenantId,
          nodeId: val.node.nodeId,
          branchId: val.item.branchId,
          attempt: 1,
          startedAtHlc: val.startedHlc,
          completedAtHlc: completedHlc,
          inputDigestHex: val.inputDigestHex,
          outputDigestHex,
          promptTokensUsed: pTok,
          completionTokensUsed: cTok,
          multimodalBytesProcessed: mBytes,
          status: "OK",
        });

        this.#ports.telemetrySink?.emitStepEvent(
          redactObject({
            event: "intelligence.workflow.step",
            tenantId: graph.tenantId,
            runId,
            correlationId: context.correlationId,
            nodeId: val.node.nodeId,
            nodeKind: val.node.kind,
            stepIndex: history.length - 1,
            promptTokensUsed: pTok,
            completionTokensUsed: cTok,
          }) as Record<string, unknown>
        );

        if (
          totalPromptTokens > graph.budget.maxPromptTokens ||
          totalCompletionTokens > graph.budget.maxCompletionTokens ||
          totalMultimodalBytes > graph.budget.maxMultimodalBytes
        ) {
          terminalStatus = "BUDGET_EXHAUSTED";
          break;
        }

        if (out.suspendForHumanInput || val.node.kind === "HUMAN_APPROVAL_GATE") {
          terminalStatus = "SUSPENDED_FOR_INPUT";
          nextFrontier.push({ nodeId: val.node.nodeId, branchId: val.item.branchId });
          break;
        }

        const outgoing = topology.adjacencyByNode.get(val.node.nodeId) ?? [];
        const matching = outgoing.filter((e) => edgeMatches(slots, e));
        if (matching.length === 0) {
          return err(
            new IntelligenceWorkflowError(
              "WORKFLOW_NO_MATCHING_TRANSITION",
              `Sin arista saliente valida desde ${val.node.nodeId}.`,
              422
            )
          );
        }

        const selected = val.node.kind === "PARALLEL_FAN_OUT" ? matching : [matching[0]!];
        for (let i = 0; i < selected.length; i++) {
          const edge = selected[i]!;
          const count = (edgeTraversals[edge.edgeId] ?? 0) + 1;
          if (edge.isBackEdge && edge.maxTraversals && count > edge.maxTraversals) {
            terminalStatus = "BUDGET_EXHAUSTED";
            break;
          }
          edgeTraversals[edge.edgeId] = count;
          const targetNode = graph.nodes[edge.toNodeId];
          if (
            targetNode?.kind === "PARALLEL_JOIN" &&
            nextFrontier.some((f) => f.nodeId === edge.toNodeId)
          ) {
            continue;
          }
          nextFrontier.push({
            nodeId: edge.toNodeId,
            branchId: val.node.kind === "PARALLEL_FAN_OUT" ? `${val.item.branchId}.b${i}` : val.item.branchId,
          });
        }
      }

      frontier = nextFrontier;
      if (this.#ports.checkpointStore) {
        const snap = await this.#snapshot(
          graph,
          runId,
          terminalStatus ?? "RUNNING",
          frontier.map((f) => f.nodeId),
          slots,
          nodeVisits,
          edgeTraversals,
          history
        );
        const saveRes = await this.#ports.checkpointStore.saveCheckpoint(snap, context);
        if (!saveRes.ok) return saveRes;
      }
    }

    return ok(
      await this.#snapshot(
        graph,
        runId,
        terminalStatus ?? "COMPLETED",
        frontier.map((f) => f.nodeId),
        slots,
        nodeVisits,
        edgeTraversals,
        history
      )
    );
  }

  async #snapshot(
    graph: WorkflowGraphDefinition,
    runId: string,
    status: "RUNNING" | WorkflowTerminalStatus,
    activeNodeIds: readonly string[],
    slots: Readonly<Record<string, unknown>>,
    nodeVisitCounts: Readonly<Record<string, number>>,
    edgeTraversalCounts: Readonly<Record<string, number>>,
    history: readonly WorkflowStepRecord[]
  ): Promise<WorkflowBlackboardState> {
    const lastHlc = history.length > 0 ? history[history.length - 1]!.completedAtHlc : this.#hlc.now();
    const stateDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({
        runId,
        tenantId: graph.tenantId,
        graphId: graph.graphId,
        graphVersion: graph.version,
        status,
        activeNodeIds,
        slots,
        nodeVisitCounts,
        edgeTraversalCounts,
        historyCount: history.length,
        lastHlc,
      })
    );
    return {
      runId,
      tenantId: graph.tenantId,
      graphId: graph.graphId,
      graphVersion: graph.version,
      status,
      activeNodeIds,
      slots,
      nodeVisitCounts,
      edgeTraversalCounts,
      history,
      lastHlc,
      stateDigestHex,
    };
  }
}
