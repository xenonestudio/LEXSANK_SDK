// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock } from "@lexsank/core-time";
import { GraphError } from "./errors.js";
import {
  DEFAULT_GRAPH_BOUNDS,
  type DependencyResolution,
  type EdgeId,
  type GraphEdge,
  type GraphNode,
  type GraphPerformanceBounds,
  type GraphTraversalOptions,
  type LineageDirection,
  type LineageTrace,
  type NodeId,
  type SerializedGraph
} from "./types.js";

function mergeLimits(partial?: Partial<GraphPerformanceBounds>): GraphPerformanceBounds {
  return {
    maxDepth: partial?.maxDepth ?? DEFAULT_GRAPH_BOUNDS.maxDepth,
    maxNodes: partial?.maxNodes ?? DEFAULT_GRAPH_BOUNDS.maxNodes,
    maxEdges: partial?.maxEdges ?? DEFAULT_GRAPH_BOUNDS.maxEdges,
    timeoutMs: partial?.timeoutMs ?? DEFAULT_GRAPH_BOUNDS.timeoutMs
  };
}

export class DirectedGraph<TNode = unknown, TEdge = string> {
  private readonly nodes = new Map<NodeId, GraphNode<TNode>>();
  private readonly edges = new Map<EdgeId, GraphEdge<TEdge>>();
  private readonly outAdj = new Map<NodeId, EdgeId[]>();
  private readonly inAdj = new Map<NodeId, EdgeId[]>();

  public get nodeCount(): number {
    return this.nodes.size;
  }

  public get edgeCount(): number {
    return this.edges.size;
  }

  public addNode(node: GraphNode<TNode>): Result<void, GraphError> {
    if (!node.id.trim()) {
      return err(new GraphError("INVALID_GRAPH", "Node id must not be empty"));
    }
    if (this.nodes.has(node.id)) {
      return err(new GraphError("DUPLICATE_NODE", `Duplicate node id: ${node.id}`, 409));
    }
    this.nodes.set(node.id, node);
    this.outAdj.set(node.id, []);
    this.inAdj.set(node.id, []);
    return ok(undefined);
  }

  public addEdge(edge: GraphEdge<TEdge>): Result<void, GraphError> {
    if (!edge.id.trim()) {
      return err(new GraphError("INVALID_GRAPH", "Edge id must not be empty"));
    }
    if (this.edges.has(edge.id)) {
      return err(new GraphError("DUPLICATE_EDGE", `Duplicate edge id: ${edge.id}`, 409));
    }
    if (!this.nodes.has(edge.from)) {
      return err(new GraphError("NODE_NOT_FOUND", `Source node not found: ${edge.from}`, 404));
    }
    if (!this.nodes.has(edge.to)) {
      return err(new GraphError("NODE_NOT_FOUND", `Target node not found: ${edge.to}`, 404));
    }
    this.edges.set(edge.id, edge);
    this.outAdj.get(edge.from)?.push(edge.id);
    this.inAdj.get(edge.to)?.push(edge.id);
    return ok(undefined);
  }

  public getNode(id: NodeId): GraphNode<TNode> | undefined {
    return this.nodes.get(id);
  }

  public getOutgoing(id: NodeId): readonly GraphEdge<TEdge>[] {
    const ids = this.outAdj.get(id) ?? [];
    const out: GraphEdge<TEdge>[] = [];
    for (const eid of ids) {
      const e = this.edges.get(eid);
      if (e) out.push(e);
    }
    return out;
  }

  public getIncoming(id: NodeId): readonly GraphEdge<TEdge>[] {
    const ids = this.inAdj.get(id) ?? [];
    const out: GraphEdge<TEdge>[] = [];
    for (const eid of ids) {
      const e = this.edges.get(eid);
      if (e) out.push(e);
    }
    return out;
  }

  public filterNodes(kind: string): readonly GraphNode<TNode>[] {
    const out: GraphNode<TNode>[] = [];
    for (const node of this.nodes.values()) {
      if (node.kind === kind) out.push(node);
    }
    return out;
  }

  public topologicalSort(options?: GraphTraversalOptions): Result<DependencyResolution, GraphError> {
    if (options?.signal?.aborted) {
      return err(new GraphError("ABORTED", "Topological sort aborted", 499));
    }
    const limits = mergeLimits(options?.limits);
    if (this.nodes.size > limits.maxNodes || this.edges.size > limits.maxEdges) {
      return err(new GraphError("LIMIT_EXCEEDED", "Graph exceeds configured traversal bounds", 413));
    }

    const inDegree = new Map<NodeId, number>();
    const sortedNodeIds = [...this.nodes.keys()].sort();
    for (const id of sortedNodeIds) {
      inDegree.set(id, (this.inAdj.get(id) ?? []).length);
    }

    const queue: NodeId[] = sortedNodeIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
    const order: NodeId[] = [];
    let head = 0;

    while (head < queue.length) {
      if (options?.signal?.aborted) {
        return err(new GraphError("ABORTED", "Topological sort aborted", 499));
      }
      const current = queue[head++];
      if (current === undefined) break;
      order.push(current);

      const outEdgeIds = this.outAdj.get(current) ?? [];
      for (const eid of outEdgeIds) {
        const edge = this.edges.get(eid);
        if (!edge) continue;
        const nextDeg = (inDegree.get(edge.to) ?? 0) - 1;
        inDegree.set(edge.to, nextDeg);
        if (nextDeg === 0) queue.push(edge.to);
      }
    }

    if (order.length !== this.nodes.size) {
      return err(new GraphError("CYCLE_DETECTED", "Directed graph contains at least one cycle", 409));
    }

    return ok({ order, hasCycle: false });
  }

  public traceLineage(
    rootId: NodeId,
    direction: LineageDirection,
    options?: GraphTraversalOptions
  ): Result<LineageTrace, GraphError> {
    if (options?.signal?.aborted) {
      return err(new GraphError("ABORTED", "Lineage trace aborted", 499));
    }
    if (!this.nodes.has(rootId)) {
      return err(new GraphError("NODE_NOT_FOUND", `Root node not found: ${rootId}`, 404));
    }

    const clock = options?.clock ?? new SystemClock();
    const limits = mergeLimits(options?.limits);
    const visited = new Set<NodeId>([rootId]);
    const visitedList: NodeId[] = [];
    const queue: Array<{ id: NodeId; depth: number }> = [{ id: rootId, depth: 0 }];
    let edgesTraversed = 0;
    let maxDepthReached = 0;
    let head = 0;

    while (head < queue.length) {
      if (options?.signal?.aborted) {
        return err(new GraphError("ABORTED", "Lineage trace aborted", 499));
      }
      const item = queue[head++];
      if (!item) break;
      if (item.depth > limits.maxDepth) {
        return err(new GraphError("LIMIT_EXCEEDED", `Lineage exceeded maxDepth (${limits.maxDepth})`, 413));
      }
      if (item.depth > maxDepthReached) maxDepthReached = item.depth;
      if (item.id !== rootId) visitedList.push(item.id);
      if (visited.size > limits.maxNodes) {
        return err(new GraphError("LIMIT_EXCEEDED", `Lineage exceeded maxNodes (${limits.maxNodes})`, 413));
      }

      const adj = direction === "downstream" ? (this.outAdj.get(item.id) ?? []) : (this.inAdj.get(item.id) ?? []);
      for (const eid of adj) {
        edgesTraversed += 1;
        if (edgesTraversed > limits.maxEdges) {
          return err(new GraphError("LIMIT_EXCEEDED", `Lineage exceeded maxEdges (${limits.maxEdges})`, 413));
        }
        const edge = this.edges.get(eid);
        if (!edge) continue;
        const neighbor = direction === "downstream" ? edge.to : edge.from;
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push({ id: neighbor, depth: item.depth + 1 });
        }
      }
    }

    return ok({
      rootId,
      direction,
      visitedNodeIds: visitedList,
      maxDepthReached,
      tracedAtMs: clock.nowMs()
    });
  }

  public async serialize(): Promise<SerializedGraph<TNode, TEdge>> {
    const nodes = [...this.nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const edges = [...this.edges.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const json = canonicalJson({ edges, nodes });
    const hash = await digestHex("SHA-256", json);
    return {
      nodes,
      edges,
      canonicalJson: json,
      digestHex: hash
    };
  }
}
