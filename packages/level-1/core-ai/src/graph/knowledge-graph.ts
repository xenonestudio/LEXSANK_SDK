// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, SystemClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";

export interface KnowledgeNode {
  readonly nodeId: string;
  readonly tenantId: string;
  readonly label: string;
  readonly embeddingVectorId?: string;
  readonly properties: Readonly<Record<string, unknown>>;
}

export interface KnowledgeEdge {
  readonly edgeId: string;
  readonly tenantId: string;
  readonly sourceId: string;
  readonly relation: string;
  readonly targetId: string;
  readonly weight: number;
  readonly confidence: number;
  readonly validFromMs: number;
  readonly validToMs?: number;
  readonly hlc: HlcStamp;
}

export class TenantKnowledgeGraph {
  readonly #nodes = new Map<string, KnowledgeNode>();
  readonly #outEdges = new Map<string, KnowledgeEdge[]>();
  readonly #inEdges = new Map<string, KnowledgeEdge[]>();
  readonly #clock: ClockProvider;
  readonly #hlc: BoundedHlcClock;

  constructor(public readonly tenantId: string, nodeId: string, clock?: ClockProvider) {
    this.#clock = clock ?? new SystemClock();
    this.#hlc = new BoundedHlcClock(nodeId, this.#clock);
  }

  public addNode(node: KnowledgeNode): Result<void, { code: string; message: string }> {
    if (node.tenantId !== this.tenantId) {
      return err({ code: "ERR_TENANT_MISMATCH", message: "Nodo no pertenece al tenant del grafo." });
    }
    this.#nodes.set(node.nodeId, Object.freeze({ ...node, properties: Object.freeze({ ...node.properties }) }));
    if (!this.#outEdges.has(node.nodeId)) this.#outEdges.set(node.nodeId, []);
    if (!this.#inEdges.has(node.nodeId)) this.#inEdges.set(node.nodeId, []);
    return ok(undefined);
  }

  public addEdge(
    edge: Omit<KnowledgeEdge, "hlc">
  ): Result<KnowledgeEdge, { code: string; message: string }> {
    if (edge.tenantId !== this.tenantId) {
      return err({ code: "ERR_TENANT_MISMATCH", message: "Arista no pertenece al tenant del grafo." });
    }
    if (!this.#nodes.has(edge.sourceId) || !this.#nodes.has(edge.targetId)) {
      return err({ code: "NODE_NOT_FOUND", message: "Nodo origen o destino no existe en el grafo." });
    }
    const stamped: KnowledgeEdge = Object.freeze({ ...edge, hlc: this.#hlc.now() });
    this.#outEdges.get(edge.sourceId)!.push(stamped);
    this.#inEdges.get(edge.targetId)!.push(stamped);
    return ok(stamped);
  }

  public traverseNeighbors(
    startNodeId: string,
    maxHops = 2,
    atTimeMs = this.#clock.nowMs()
  ): readonly KnowledgeNode[] {
    const visited = new Set<string>([startNodeId]);
    let frontier: string[] = [startNodeId];
    for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const edge of this.#outEdges.get(id) ?? []) {
          if (edge.validFromMs > atTimeMs || (edge.validToMs !== undefined && edge.validToMs <= atTimeMs)) {
            continue;
          }
          if (!visited.has(edge.targetId)) {
            visited.add(edge.targetId);
            next.push(edge.targetId);
          }
        }
      }
      frontier = next;
    }
    const out: KnowledgeNode[] = [];
    for (const id of visited) {
      const n = this.#nodes.get(id);
      if (n) out.push(n);
    }
    return out;
  }
}
