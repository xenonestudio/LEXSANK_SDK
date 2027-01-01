// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  IntelligenceWorkflowError,
  type WorkflowEdgeSpec,
  type WorkflowGraphDefinition,
} from "./workflow-contracts.js";

export interface ValidatedWorkflowTopology {
  readonly graph: WorkflowGraphDefinition;
  readonly adjacencyByNode: ReadonlyMap<string, readonly WorkflowEdgeSpec[]>;
  readonly reverseAdjacencyByNode: ReadonlyMap<string, readonly WorkflowEdgeSpec[]>;
  readonly terminalNodeIds: ReadonlySet<string>;
}

export function validateWorkflowTopology(
  graph: WorkflowGraphDefinition,
  context: ExecutionContext
): Result<ValidatedWorkflowTopology, IntelligenceWorkflowError> {
  if (!graph.tenantId || graph.tenantId !== context.tenantId) {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_TENANT_MISMATCH",
        "El tenantId del grafo de trabajo no coincide con el ExecutionContext activo.",
        403,
        { graphTenantId: graph.tenantId, contextTenantId: context.tenantId }
      )
    );
  }

  const budget = graph.budget;
  if (
    budget.maxTotalSteps <= 0 ||
    budget.maxWallTimeMs <= 0 ||
    budget.maxNodeRevisits <= 0 ||
    budget.maxConcurrentBranches <= 0 ||
    budget.maxPromptTokens <= 0 ||
    budget.maxCompletionTokens <= 0 ||
    budget.maxMultimodalBytes <= 0
  ) {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_INVALID_BUDGET",
        "Todos los parametros de ExecutionBudgetSpec deben ser estrictamente positivos.",
        400
      )
    );
  }

  const entryNode = graph.nodes[graph.entryNodeId];
  if (!entryNode || entryNode.kind !== "ENTRY") {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_INVALID_ENTRY",
        "El nodo de entrada no existe o no tiene tipo ENTRY.",
        400,
        { entryNodeId: graph.entryNodeId }
      )
    );
  }

  const adjacency = new Map<string, WorkflowEdgeSpec[]>();
  const reverseAdjacency = new Map<string, WorkflowEdgeSpec[]>();
  const terminalNodeIds = new Set<string>();

  for (const [nodeId, spec] of Object.entries(graph.nodes)) {
    if (spec.nodeId !== nodeId) {
      return err(
        new IntelligenceWorkflowError(
          "WORKFLOW_NODE_KEY_MISMATCH",
          "La clave del mapa nodes no coincide con spec.nodeId.",
          400,
          { mapKey: nodeId, specNodeId: spec.nodeId }
        )
      );
    }
    if (spec.timeoutMs <= 0) {
      return err(
        new IntelligenceWorkflowError(
          "WORKFLOW_INVALID_NODE_TIMEOUT",
          "Cada nodo debe definir timeoutMs > 0.",
          400,
          { nodeId }
        )
      );
    }
    adjacency.set(nodeId, []);
    reverseAdjacency.set(nodeId, []);
    if (spec.kind === "TERMINAL") terminalNodeIds.add(nodeId);
  }

  if (terminalNodeIds.size === 0) {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_NO_TERMINAL_NODE",
        "El grafo debe declarar al menos un nodo de tipo TERMINAL.",
        400
      )
    );
  }

  const seenEdgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (seenEdgeIds.has(edge.edgeId)) {
      return err(
        new IntelligenceWorkflowError(
          "WORKFLOW_DUPLICATE_EDGE_ID",
          "Identificador de arista duplicado en el grafo.",
          400,
          { edgeId: edge.edgeId }
        )
      );
    }
    seenEdgeIds.add(edge.edgeId);

    const outList = adjacency.get(edge.fromNodeId);
    const inList = reverseAdjacency.get(edge.toNodeId);
    if (!outList || !inList) {
      return err(
        new IntelligenceWorkflowError(
          "WORKFLOW_DANGLING_EDGE",
          "Una arista referencia un nodo inexistente.",
          400,
          { edgeId: edge.edgeId, fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId }
        )
      );
    }
    if (graph.nodes[edge.fromNodeId]!.kind === "TERMINAL") {
      return err(
        new IntelligenceWorkflowError(
          "WORKFLOW_TERMINAL_OUTGOING_EDGE",
          "Un nodo TERMINAL no puede tener aristas salientes.",
          400,
          { edgeId: edge.edgeId, fromNodeId: edge.fromNodeId }
        )
      );
    }
    outList.push(edge);
    inList.push(edge);
  }

  for (const list of adjacency.values()) {
    list.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0));
  }

  for (const [nodeId, spec] of Object.entries(graph.nodes)) {
    if (spec.kind === "PARALLEL_JOIN") {
      const inEdges = reverseAdjacency.get(nodeId) ?? [];
      if (inEdges.length < 2) {
        return err(
          new IntelligenceWorkflowError(
            "WORKFLOW_INVALID_JOIN_DEGREE",
            "Un nodo PARALLEL_JOIN requiere al menos 2 aristas entrantes.",
            400,
            { nodeId, inDegree: inEdges.length }
          )
        );
      }
      if (spec.joinPolicy === "QUORUM_K") {
        const k = spec.quorumCount ?? 0;
        if (k < 1 || k > inEdges.length) {
          return err(
            new IntelligenceWorkflowError(
              "WORKFLOW_INVALID_QUORUM",
              "quorumCount debe cumplir 1 <= quorumCount <= grado de entrada.",
              400,
              { nodeId, quorumCount: k, inDegree: inEdges.length }
            )
          );
        }
      }
    }
  }

  // BFS directa
  const reachable = new Set<string>([graph.entryNodeId]);
  const fQueue: string[] = [graph.entryNodeId];
  let fHead = 0;
  while (fHead < fQueue.length) {
    const curr = fQueue[fHead++]!;
    for (const edge of adjacency.get(curr) ?? []) {
      if (!reachable.has(edge.toNodeId)) {
        reachable.add(edge.toNodeId);
        fQueue.push(edge.toNodeId);
      }
    }
  }
  if (reachable.size !== Object.keys(graph.nodes).length) {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_UNREACHABLE_NODES",
        "Existen nodos inalcanzables desde el nodo de entrada.",
        400
      )
    );
  }

  // BFS inversa desde terminales
  const canReachTerminal = new Set<string>(terminalNodeIds);
  const rQueue: string[] = [...terminalNodeIds];
  let rHead = 0;
  while (rHead < rQueue.length) {
    const curr = rQueue[rHead++]!;
    for (const edge of reverseAdjacency.get(curr) ?? []) {
      if (!canReachTerminal.has(edge.fromNodeId)) {
        canReachTerminal.add(edge.fromNodeId);
        rQueue.push(edge.fromNodeId);
      }
    }
  }
  if (canReachTerminal.size !== Object.keys(graph.nodes).length) {
    return err(
      new IntelligenceWorkflowError(
        "WORKFLOW_DEAD_END_NODES",
        "Existen nodos sin camino hacia ningun nodo TERMINAL.",
        400
      )
    );
  }

  // DFS iterativo de 3 colores para ciclos explicitamente acotados (sin riesgo de stack overflow)
  const color = new Map<string, 0 | 1 | 2>();
  for (const nodeId of Object.keys(graph.nodes)) color.set(nodeId, 0);

  const stack: Array<{ nodeId: string; edgeIdx: number }> = [{ nodeId: graph.entryNodeId, edgeIdx: 0 }];
  color.set(graph.entryNodeId, 1);

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    const outEdges = adjacency.get(frame.nodeId) ?? [];
    if (frame.edgeIdx >= outEdges.length) {
      color.set(frame.nodeId, 2);
      stack.pop();
      continue;
    }

    const edge = outEdges[frame.edgeIdx++]!;
    const c = color.get(edge.toNodeId) ?? 0;
    if (c === 1) {
      if (!edge.isBackEdge || !Number.isSafeInteger(edge.maxTraversals) || (edge.maxTraversals ?? 0) < 1) {
        return err(
          new IntelligenceWorkflowError(
            "WORKFLOW_UNBOUNDED_CYCLE",
            "Ciclo detectado sin isBackEdge=true y maxTraversals >= 1.",
            400,
            { edgeId: edge.edgeId, fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId }
          )
        );
      }
      if ((edge.maxTraversals ?? 0) > budget.maxNodeRevisits) {
        return err(
          new IntelligenceWorkflowError(
            "WORKFLOW_CYCLE_EXCEEDS_REVISIT_BUDGET",
            "maxTraversals supera budget.maxNodeRevisits.",
            400,
            { edgeId: edge.edgeId, maxTraversals: edge.maxTraversals }
          )
        );
      }
    } else if (c === 0) {
      color.set(edge.toNodeId, 1);
      stack.push({ nodeId: edge.toNodeId, edgeIdx: 0 });
    }
  }

  return ok({
    graph,
    adjacencyByNode: adjacency,
    reverseAdjacencyByNode: reverseAdjacency,
    terminalNodeIds,
  });
}
