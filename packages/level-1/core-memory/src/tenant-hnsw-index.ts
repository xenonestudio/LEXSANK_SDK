// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import {
  type HnswIndexConfig,
  MemoryError,
  type VectorRecord,
  type VectorSearchResult,
} from "./hnsw-types.js";

interface HnswNode {
  readonly internalId: number;
  readonly vectorId: string;
  readonly vector: Float32Array;
  readonly level: number;
  readonly hlc: HlcStamp;
  readonly neighbors: Map<number, Set<number>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function validateVectorValues(vector: Float32Array, expectedDims: number, tenantId: string): Result<void, MemoryError> {
  if (vector.length !== expectedDims) {
    return err(
      new MemoryError(
        "ERR_MEMORY_BOUNDARY_VIOLATION",
        `Dimension de vector (${vector.length}) no coincide con la configuracion del indice (${expectedDims}).`,
        400,
        tenantId
      )
    );
  }
  for (let i = 0; i < vector.length; i++) {
    const v = vector[i]!;
    if (!Number.isFinite(v)) {
      return err(
        new MemoryError(
          "ERR_VECTOR_POISONING",
          `Componente no finito (NaN/Infinity) detectado en posicion ${i}.`,
          400,
          tenantId
        )
      );
    }
  }
  return ok(undefined);
}

export class TenantHnswIndex {
  public readonly tenantId: string;
  public readonly config: HnswIndexConfig;
  readonly #hlc: BoundedHlcClock;
  readonly #nodes = new Map<number, HnswNode>();
  readonly #vectorIdToInternal = new Map<string, number>();
  #enterNodeId: number | null = null;
  #maxLevel = -1;
  #nextInternalId = 0;
  #rngState = 0x2f6e2b1;

  constructor(tenantId: string, config: HnswIndexConfig, nodeId: string, clock?: ClockProvider) {
    this.tenantId = tenantId;
    this.config = Object.freeze({ ...config });
    this.#hlc = new BoundedHlcClock(nodeId, clock);
  }

  public get nodeCount(): number {
    return this.#nodes.size;
  }

  public insert(record: VectorRecord): Result<HlcStamp, MemoryError> {
    if (record.tenantId !== this.tenantId) {
      return err(
        new MemoryError(
          "ERR_TENANT_MISMATCH",
          `Registro de tenant "${record.tenantId}" rechazado en indice de "${this.tenantId}".`,
          403,
          this.tenantId
        )
      );
    }

    const valid = validateVectorValues(record.vector, this.config.dimensions, this.tenantId);
    if (!valid.ok) return valid;

    const maxNodes = this.config.maxNodes ?? 100_000;
    const isUpdate = this.#vectorIdToInternal.has(record.vectorId);
    if (!isUpdate && this.#nodes.size >= maxNodes) {
      return err(
        new MemoryError(
          "ERR_QUOTA_EXCEEDED",
          `Limite maximo de nodos HNSW (${maxNodes}) alcanzado para tenant ${this.tenantId}.`,
          429,
          this.tenantId
        )
      );
    }

    if (isUpdate) {
      this.delete(record.vectorId);
    }

    const internalId = this.#nextInternalId++;
    const level = this.#generateRandomLevel();
    const clonedVector = new Float32Array(record.vector);
    const neighbors = new Map<number, Set<number>>();
    for (let l = 0; l <= level; l++) {
      neighbors.set(l, new Set());
    }

    const hlc = this.#hlc.now();
    let metadata: Readonly<Record<string, unknown>> | undefined;
    if (record.metadata) {
      try {
        const sanitized = redactObject(record.metadata);
        metadata = deepFreeze(JSON.parse(canonicalJson(sanitized)) as Record<string, unknown>);
      } catch (cause) {
        return err(
          new MemoryError(
            "ERR_VECTOR_POISONING",
            `Metadata no canonizable: ${cause instanceof Error ? cause.message : String(cause)}`,
            400,
            this.tenantId
          )
        );
      }
    }

    const newNode: HnswNode = {
      internalId,
      vectorId: record.vectorId,
      vector: clonedVector,
      level,
      hlc,
      neighbors,
      ...(metadata !== undefined ? { metadata } : {}),
    };

    this.#nodes.set(internalId, newNode);
    this.#vectorIdToInternal.set(record.vectorId, internalId);

    if (this.#enterNodeId === null) {
      this.#enterNodeId = internalId;
      this.#maxLevel = level;
      return ok(hlc);
    }

    let currentId = this.#enterNodeId;
    for (let l = this.#maxLevel; l > level; l--) {
      currentId = this.#greedySearchLayer(clonedVector, currentId, l);
    }

    const connectTop = Math.min(level, this.#maxLevel);
    for (let l = connectTop; l >= 0; l--) {
      const mLimit = l === 0 ? this.config.maxM0 : this.config.maxM;
      const candidates = this.#searchLayer(clonedVector, currentId, this.config.efConstruction, l);
      const selected = candidates.filter((c) => c.id !== internalId).slice(0, mLimit);
      const ownSet = newNode.neighbors.get(l)!;

      for (const cand of selected) {
        const peer = this.#nodes.get(cand.id);
        if (!peer) continue;
        ownSet.add(peer.internalId);
        let peerSet = peer.neighbors.get(l);
        if (!peerSet) {
          peerSet = new Set();
          peer.neighbors.set(l, peerSet);
        }
        peerSet.add(internalId);
        if (peerSet.size > mLimit) {
          this.#pruneNeighbors(peer, peerSet, mLimit);
        }
      }
      if (selected.length > 0) {
        currentId = selected[0]!.id;
      }
    }

    if (level > this.#maxLevel) {
      this.#enterNodeId = internalId;
      this.#maxLevel = level;
    }

    return ok(hlc);
  }

  public delete(vectorId: string): boolean {
    const internalId = this.#vectorIdToInternal.get(vectorId);
    if (internalId === undefined) return false;
    const node = this.#nodes.get(internalId);
    if (node) {
      for (const [layer, adj] of node.neighbors.entries()) {
        for (const peerId of adj) {
          this.#nodes.get(peerId)?.neighbors.get(layer)?.delete(internalId);
        }
      }
      node.vector.fill(0);
    }
    this.#nodes.delete(internalId);
    this.#vectorIdToInternal.delete(vectorId);

    if (this.#enterNodeId === internalId) {
      let bestId: number | null = null;
      let bestLevel = -1;
      for (const candidate of this.#nodes.values()) {
        if (candidate.level > bestLevel) {
          bestLevel = candidate.level;
          bestId = candidate.internalId;
        }
      }
      this.#enterNodeId = bestId;
      this.#maxLevel = bestLevel;
    }
    return true;
  }

  public search(
    queryVector: Float32Array,
    k: number
  ): Result<readonly VectorSearchResult[], MemoryError> {
    const valid = validateVectorValues(queryVector, this.config.dimensions, this.tenantId);
    if (!valid.ok) return valid;

    if (!Number.isInteger(k) || k <= 0 || this.#nodes.size === 0 || this.#enterNodeId === null) {
      return ok([]);
    }
    const boundedK = Math.min(k, this.#nodes.size);

    let currentId = this.#enterNodeId;
    for (let l = this.#maxLevel; l > 0; l--) {
      currentId = this.#greedySearchLayer(queryVector, currentId, l);
    }

    const ef = Math.max(this.config.efSearch, boundedK);
    const candidates = this.#searchLayer(queryVector, currentId, ef, 0).slice(0, boundedK);

    const mapped: VectorSearchResult[] = [];
    for (const c of candidates) {
      const node = this.#nodes.get(c.id);
      if (!node) continue;
      mapped.push(
        Object.freeze({
          vectorId: node.vectorId,
          score: this.config.metric === "inner_product" ? -c.dist : 1.0 / (1.0 + Math.max(0, c.dist)),
          distance: c.dist,
          hlc: node.hlc,
          ...(node.metadata !== undefined ? { metadata: node.metadata } : {}),
        })
      );
    }
    return ok(Object.freeze(mapped));
  }

  public async exportDigestHex(): Promise<string> {
    const orderedIds = Array.from(this.#vectorIdToInternal.keys()).sort();
    return digestHex("SHA-256", canonicalJson({ tenantId: this.tenantId, orderedIds }));
  }

  public clearAndZeroize(): number {
    const count = this.#nodes.size;
    for (const node of this.#nodes.values()) {
      node.vector.fill(0);
    }
    this.#nodes.clear();
    this.#vectorIdToInternal.clear();
    this.#enterNodeId = null;
    this.#maxLevel = -1;
    return count;
  }

  #computeDistance(a: Float32Array, b: Float32Array): number {
    if (this.config.metric === "cosine") {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < a.length; i++) {
        const av = a[i]!;
        const bv = b[i]!;
        dot += av * bv;
        normA += av * av;
        normB += bv * bv;
      }
      const denom = Math.sqrt(normA) * Math.sqrt(normB);
      if (denom === 0) return 1.0;
      return 1.0 - dot / denom;
    }
    if (this.config.metric === "l2") {
      let sum = 0;
      for (let i = 0; i < a.length; i++) {
        const diff = a[i]! - b[i]!;
        sum += diff * diff;
      }
      return Math.sqrt(sum);
    }
    let dot = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i]! * b[i]!;
    }
    return -dot;
  }

  #greedySearchLayer(query: Float32Array, entryId: number, layer: number): number {
    let currId = entryId;
    const entryNode = this.#nodes.get(entryId);
    if (!entryNode) return entryId;
    let currDist = this.#computeDistance(query, entryNode.vector);
    let improved = true;

    while (improved) {
      improved = false;
      const node = this.#nodes.get(currId);
      const adj = node?.neighbors.get(layer);
      if (!adj) break;
      for (const peerId of adj) {
        const peer = this.#nodes.get(peerId);
        if (!peer) continue;
        const d = this.#computeDistance(query, peer.vector);
        if (d < currDist) {
          currDist = d;
          currId = peerId;
          improved = true;
        }
      }
    }
    return currId;
  }

  #searchLayer(
    query: Float32Array,
    entryId: number,
    ef: number,
    layer: number
  ): Array<{ id: number; dist: number }> {
    const entryNode = this.#nodes.get(entryId);
    if (!entryNode) return [];

    const visited = new Set<number>([entryId]);
    const entryDist = this.#computeDistance(query, entryNode.vector);

    // Min-heap for closest candidates to explore
    const candIds: number[] = [entryId];
    const candDists: number[] = [entryDist];
    // Max-heap for top-ef closest results (root = furthest kept result)
    const resIds: number[] = [entryId];
    const resDists: number[] = [entryDist];

    const pushMin = (id: number, dist: number): void => {
      candIds.push(id);
      candDists.push(dist);
      let i = candIds.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (candDists[p]! <= candDists[i]!) break;
        [candIds[p], candIds[i]] = [candIds[i]!, candIds[p]!];
        [candDists[p], candDists[i]] = [candDists[i]!, candDists[p]!];
        i = p;
      }
    };

    const popMin = (): { id: number; dist: number } => {
      const id = candIds[0]!;
      const dist = candDists[0]!;
      const lastId = candIds.pop()!;
      const lastDist = candDists.pop()!;
      if (candIds.length > 0) {
        candIds[0] = lastId;
        candDists[0] = lastDist;
        let i = 0;
        const n = candIds.length;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < n && candDists[l]! < candDists[smallest]!) smallest = l;
          if (r < n && candDists[r]! < candDists[smallest]!) smallest = r;
          if (smallest === i) break;
          [candIds[i], candIds[smallest]] = [candIds[smallest]!, candIds[i]!];
          [candDists[i], candDists[smallest]] = [candDists[smallest]!, candDists[i]!];
          i = smallest;
        }
      }
      return { id, dist };
    };

    const pushMax = (id: number, dist: number): void => {
      resIds.push(id);
      resDists.push(dist);
      let i = resIds.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (resDists[p]! >= resDists[i]!) break;
        [resIds[p], resIds[i]] = [resIds[i]!, resIds[p]!];
        [resDists[p], resDists[i]] = [resDists[i]!, resDists[p]!];
        i = p;
      }
    };

    const replaceMaxRoot = (id: number, dist: number): void => {
      resIds[0] = id;
      resDists[0] = dist;
      let i = 0;
      const n = resIds.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let largest = i;
        if (l < n && resDists[l]! > resDists[largest]!) largest = l;
        if (r < n && resDists[r]! > resDists[largest]!) largest = r;
        if (largest === i) break;
        [resIds[i], resIds[largest]] = [resIds[largest]!, resIds[i]!];
        [resDists[i], resDists[largest]] = [resDists[largest]!, resDists[i]!];
        i = largest;
      }
    };

    while (candIds.length > 0) {
      const current = popMin();
      if (resIds.length >= ef && current.dist > resDists[0]!) break;

      const node = this.#nodes.get(current.id);
      const adj = node?.neighbors.get(layer);
      if (!adj) continue;
      for (const peerId of adj) {
        if (visited.has(peerId)) continue;
        visited.add(peerId);
        const peer = this.#nodes.get(peerId);
        if (!peer) continue;
        const dist = this.#computeDistance(query, peer.vector);
        if (resIds.length < ef) {
          pushMin(peerId, dist);
          pushMax(peerId, dist);
        } else if (dist < resDists[0]!) {
          pushMin(peerId, dist);
          replaceMaxRoot(peerId, dist);
        }
      }
    }

    const results: Array<{ id: number; dist: number }> = new Array(resIds.length);
    for (let i = 0; i < resIds.length; i++) {
      results[i] = { id: resIds[i]!, dist: resDists[i]! };
    }
    results.sort((a, b) => a.dist - b.dist);
    return results;
  }

  #pruneNeighbors(node: HnswNode, peerSet: Set<number>, maxConnections: number): void {
    const scored: Array<{ id: number; dist: number }> = [];
    for (const id of peerSet) {
      const peer = this.#nodes.get(id);
      if (!peer) continue;
      scored.push({ id, dist: this.#computeDistance(node.vector, peer.vector) });
    }
    scored.sort((a, b) => a.dist - b.dist);
    peerSet.clear();
    for (let i = 0; i < Math.min(maxConnections, scored.length); i++) {
      peerSet.add(scored[i]!.id);
    }
  }

  #generateRandomLevel(): number {
    this.#rngState = (Math.imul(this.#rngState, 1664525) + 1013904223) >>> 0;
    const uniform = Math.max(1e-5, this.#rngState / 0xffffffff);
    return Math.floor(-Math.log(uniform) * this.config.ml);
  }
}
