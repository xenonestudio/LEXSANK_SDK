// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ClockProvider } from "@lexsank/core-time";

export type NodeId = string;
export type EdgeId = string;

export interface GraphNode<TData = unknown> {
  readonly id: NodeId;
  readonly kind: string;
  readonly data: TData;
}

export interface GraphEdge<TRelation = string> {
  readonly id: EdgeId;
  readonly from: NodeId;
  readonly to: NodeId;
  readonly relation: TRelation;
  readonly weight?: number;
}

export interface GraphPerformanceBounds {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxEdges: number;
  readonly timeoutMs: number;
}

export const DEFAULT_GRAPH_BOUNDS: GraphPerformanceBounds = {
  maxDepth: 64,
  maxNodes: 10_000,
  maxEdges: 50_000,
  timeoutMs: 200
};

export interface GraphTraversalOptions {
  readonly clock?: ClockProvider;
  readonly limits?: Partial<GraphPerformanceBounds>;
  readonly signal?: AbortSignal;
}

export type LineageDirection = "upstream" | "downstream";

export interface LineageTrace {
  readonly rootId: NodeId;
  readonly direction: LineageDirection;
  readonly visitedNodeIds: readonly NodeId[];
  readonly maxDepthReached: number;
  readonly tracedAtMs: number;
}

export interface DependencyResolution {
  readonly order: readonly NodeId[];
  readonly hasCycle: boolean;
}

export interface SerializedGraph<TNode = unknown, TEdge = string> {
  readonly nodes: readonly GraphNode<TNode>[];
  readonly edges: readonly GraphEdge<TEdge>[];
  readonly canonicalJson: string;
  readonly digestHex: string;
}
