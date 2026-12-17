// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider, HlcStamp } from "@lexsank/core-time";
import {
  DEFAULT_HNSW_CONFIG,
  type HnswIndexConfig,
  MemoryError,
  type MemoryTenantGatePort,
  type VectorRecord,
  type VectorSearchResult,
} from "./hnsw-types.js";
import { TenantHnswIndex } from "./tenant-hnsw-index.js";

export function buildMemoryPartitionKey(
  tenantId: string,
  namespace: string,
  vectorId: string
): string {
  return `t${tenantId.length}:${tenantId}|n${namespace.length}:${namespace}|v${vectorId.length}:${vectorId}`;
}

export class MultitenantVectorStore {
  readonly #indexes = new Map<string, TenantHnswIndex>();
  readonly #nodeId: string;
  readonly #config: HnswIndexConfig;
  readonly #clock: ClockProvider | undefined;
  readonly #gate: MemoryTenantGatePort | undefined;

  constructor(options: {
    nodeId: string;
    config?: HnswIndexConfig;
    clock?: ClockProvider;
    gate?: MemoryTenantGatePort;
  }) {
    this.#nodeId = options.nodeId;
    this.#config = options.config ?? DEFAULT_HNSW_CONFIG;
    this.#clock = options.clock;
    this.#gate = options.gate;
  }

  public insert(record: VectorRecord): Result<HlcStamp, MemoryError> {
    if (this.#gate && !this.#gate.assertTenantAccess(record.tenantId, "INSERT")) {
      return err(
        new MemoryError(
          "ERR_SECURITY_FAIL_CLOSED",
          `Acceso denegado (INSERT) para tenant ${record.tenantId}.`,
          403,
          record.tenantId
        )
      );
    }
    let idx = this.#indexes.get(record.tenantId);
    if (!idx) {
      idx = new TenantHnswIndex(record.tenantId, this.#config, this.#nodeId, this.#clock);
      this.#indexes.set(record.tenantId, idx);
    }
    return idx.insert(record);
  }

  public search(
    tenantId: string,
    queryVector: Float32Array,
    k: number
  ): Result<readonly VectorSearchResult[], MemoryError> {
    if (this.#gate && !this.#gate.assertTenantAccess(tenantId, "SEARCH")) {
      return err(
        new MemoryError(
          "ERR_SECURITY_FAIL_CLOSED",
          `Acceso denegado (SEARCH) para tenant ${tenantId}.`,
          403,
          tenantId
        )
      );
    }
    const idx = this.#indexes.get(tenantId);
    if (!idx) return ok([]);
    return idx.search(queryVector, k);
  }

  public delete(tenantId: string, vectorId: string): Result<boolean, MemoryError> {
    if (this.#gate && !this.#gate.assertTenantAccess(tenantId, "DELETE")) {
      return err(
        new MemoryError(
          "ERR_SECURITY_FAIL_CLOSED",
          `Acceso denegado (DELETE) para tenant ${tenantId}.`,
          403,
          tenantId
        )
      );
    }
    const idx = this.#indexes.get(tenantId);
    if (!idx) return ok(false);
    return ok(idx.delete(vectorId));
  }

  public evictTenant(tenantId: string): Result<number, MemoryError> {
    if (this.#gate && !this.#gate.assertTenantAccess(tenantId, "EVICT")) {
      return err(
        new MemoryError(
          "ERR_SECURITY_FAIL_CLOSED",
          `Acceso denegado (EVICT) para tenant ${tenantId}.`,
          403,
          tenantId
        )
      );
    }
    const idx = this.#indexes.get(tenantId);
    if (!idx) return ok(0);
    const removed = idx.clearAndZeroize();
    this.#indexes.delete(tenantId);
    return ok(removed);
  }
}
