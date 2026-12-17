// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { KernelError } from "@lexsank/core-kernel";
import type { HlcStamp } from "@lexsank/core-time";

export type VectorDistanceMetric = "cosine" | "l2" | "inner_product";

export type MemoryErrorCode =
  | "ERR_TENANT_MISMATCH"
  | "ERR_MEMORY_BOUNDARY_VIOLATION"
  | "ERR_VECTOR_POISONING"
  | "ERR_QUOTA_EXCEEDED"
  | "ERR_INDEX_NOT_FOUND"
  | "ERR_SECURITY_FAIL_CLOSED";

export class MemoryError extends KernelError {
  public readonly memoryCode: MemoryErrorCode;
  public readonly tenantId: string | undefined;

  constructor(
    memoryCode: MemoryErrorCode,
    message: string,
    statusCode = 400,
    tenantId?: string,
    details?: Record<string, unknown>
  ) {
    const mergedDetails = tenantId ? { tenantId, ...details } : details;
    super({
      code: memoryCode,
      message,
      statusCode,
      ...(mergedDetails !== undefined ? { details: mergedDetails } : {}),
    });
    this.name = "MemoryError";
    this.memoryCode = memoryCode;
    this.tenantId = tenantId;
  }
}

export interface HnswIndexConfig {
  readonly dimensions: number;
  readonly metric: VectorDistanceMetric;
  readonly maxM: number;
  readonly maxM0: number;
  readonly efConstruction: number;
  readonly efSearch: number;
  readonly ml: number;
  readonly maxNodes?: number;
}

export const DEFAULT_HNSW_CONFIG: HnswIndexConfig = Object.freeze({
  dimensions: 384,
  metric: "cosine",
  maxM: 16,
  maxM0: 32,
  efConstruction: 200,
  efSearch: 64,
  ml: 1 / Math.log(16),
  maxNodes: 100_000,
});

export interface VectorRecord {
  readonly vectorId: string;
  readonly tenantId: string;
  readonly vector: Float32Array;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface VectorSearchResult {
  readonly vectorId: string;
  readonly score: number;
  readonly distance: number;
  readonly hlc: HlcStamp;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface MemoryTenantGatePort {
  assertTenantAccess(tenantId: string, operation: "INSERT" | "SEARCH" | "DELETE" | "EVICT"): boolean;
}
