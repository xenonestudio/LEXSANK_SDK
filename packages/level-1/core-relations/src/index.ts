// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalEquals } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";

export interface RelationEdge {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly kind: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export class RelationError extends KernelError {
  public constructor(
    code: "MAX_DEPTH_EXCEEDED" | "CYCLE_DETECTED" | "GRAPH_VALIDATION_ABORTED",
    message: string,
    statusCode = 400
  ) {
    super({ code, message, statusCode });
    this.name = "RelationError";
  }
}

export function findDuplicateEdges(edges: readonly RelationEdge[]): readonly RelationEdge[] {
  const buckets = new Map<string, RelationEdge[]>();
  const duplicates: RelationEdge[] = [];

  for (const edge of edges) {
    const bucketKey = `${edge.fromId}\0${edge.toId}\0${edge.kind}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = [];
      buckets.set(bucketKey, bucket);
    }
    const isDup = bucket.some((s) => canonicalEquals(s.metadata ?? {}, edge.metadata ?? {}));
    if (isDup) {
      duplicates.push(edge);
    } else {
      bucket.push(edge);
    }
  }
  return duplicates;
}

export interface GraphValidationOptions {
  readonly maxDepth?: number;
}

export interface GraphValidationReport {
  readonly visitedNodes: readonly string[];
  readonly maxDepthReached: number;
}

export function validateRelationGraph(
  startNodeId: string,
  edges: readonly RelationEdge[],
  context: ExecutionContext,
  options?: GraphValidationOptions
): Result<GraphValidationReport, RelationError> {
  const ctx = assertActiveContext(context);
  if (!ctx.ok) {
    return err(new RelationError("GRAPH_VALIDATION_ABORTED", ctx.error.message, 499));
  }

  const maxDepth = Math.max(1, options?.maxDepth ?? 64);
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.fromId) ?? [];
    list.push(edge.toId);
    adjacency.set(edge.fromId, list);
  }

  const activeSet = new Set<string>();
  const activePath: string[] = [];
  const exploredNodes = new Set<string>();
  let maxDepthReached = 0;

  const dfs = (nodeId: string, depth: number): Result<void, RelationError> => {
    if (context.signal?.aborted) {
      return err(new RelationError("GRAPH_VALIDATION_ABORTED", "Graph validation aborted", 499));
    }
    if (depth > maxDepth) {
      return err(new RelationError("MAX_DEPTH_EXCEEDED", `Max depth ${maxDepth} exceeded at ${nodeId}`, 400));
    }
    if (activeSet.has(nodeId)) {
      const cycleStart = activePath.indexOf(nodeId);
      const cycle = [...activePath.slice(cycleStart), nodeId].join(" -> ");
      return err(new RelationError("CYCLE_DETECTED", `Cycle detected: ${cycle}`, 400));
    }
    if (exploredNodes.has(nodeId)) {
      return ok(undefined);
    }

    if (depth > maxDepthReached) maxDepthReached = depth;
    activeSet.add(nodeId);
    activePath.push(nodeId);

    const neighbors = adjacency.get(nodeId) ?? [];
    for (const nextId of neighbors) {
      const res = dfs(nextId, depth + 1);
      if (!res.ok) return res;
    }

    activePath.pop();
    activeSet.delete(nodeId);
    exploredNodes.add(nodeId);
    return ok(undefined);
  };

  const result = dfs(startNodeId, 0);
  if (!result.ok) return result;
  return ok({
    visitedNodes: Array.from(exploredNodes),
    maxDepthReached
  });
}
