// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { compareLex } from "@lexsank/core-canonical";
import type { BackendDescriptor, Precision, WorkloadProfile } from "../types.js";

export interface PoolUsage {
  readonly poolKey: string;
  readonly reservedBytes: number;
  readonly freeBytes: number;
}

export class BackendRegistry {
  private readonly backends: Map<string, BackendDescriptor>;
  private readonly poolReservations = new Map<string, number>();

  public constructor(descriptors: readonly BackendDescriptor[]) {
    const map = new Map<string, BackendDescriptor>();
    const sorted = [...descriptors].sort((a, b) => compareLex(a.backendId, b.backendId));
    for (const d of sorted) {
      map.set(d.backendId, Object.freeze({
        ...d,
        supportedPrecisions: Object.freeze([...d.supportedPrecisions]),
        supportedOps: Object.freeze([...d.supportedOps]),
        memory: Object.freeze({ ...d.memory })
      }));
    }
    this.backends = map;
  }

  public list(): readonly BackendDescriptor[] {
    return [...this.backends.values()];
  }

  public get(backendId: string): BackendDescriptor | undefined {
    return this.backends.get(backendId);
  }

  public resolvePoolKey(backend: BackendDescriptor): string {
    return backend.memory.unifiedPool && backend.memory.sharedPoolId
      ? `shared:${backend.memory.sharedPoolId}`
      : `ded:${backend.backendId}`;
  }

  /**
   * Returns deduplicated free memory for a backend, accounting for
   * shared unified memory pools (e.g., Apple M2 m2_ane / m2_gpu / m2_cpu).
   */
  public getAvailableMemoryBytes(backendId: string): number {
    const backend = this.backends.get(backendId);
    if (!backend) return 0;
    const poolKey = this.resolvePoolKey(backend);
    const reserved = this.poolReservations.get(poolKey) ?? 0;
    return Math.max(0, backend.memory.dedicatedFreeBytes - reserved);
  }

  public getTotalDeduplicatedFreeMemoryBytes(): number {
    const seenPools = new Map<string, number>();
    for (const backend of this.backends.values()) {
      const poolKey = this.resolvePoolKey(backend);
      const currentFree = this.getAvailableMemoryBytes(backend.backendId);
      const prev = seenPools.get(poolKey);
      if (prev === undefined || currentFree < prev) {
        seenPools.set(poolKey, currentFree);
      }
    }
    let total = 0;
    for (const v of seenPools.values()) total += v;
    return total;
  }

  public reserveMemory(backendId: string, bytes: number): boolean {
    if (bytes <= 0) return true;
    const backend = this.backends.get(backendId);
    if (!backend) return false;
    const available = this.getAvailableMemoryBytes(backendId);
    if (bytes > available) return false;
    const poolKey = this.resolvePoolKey(backend);
    this.poolReservations.set(poolKey, (this.poolReservations.get(poolKey) ?? 0) + bytes);
    return true;
  }

  public releaseMemory(backendId: string, bytes: number): void {
    if (bytes <= 0) return;
    const backend = this.backends.get(backendId);
    if (!backend) return;
    const poolKey = this.resolvePoolKey(backend);
    const current = this.poolReservations.get(poolKey) ?? 0;
    const next = Math.max(0, current - bytes);
    if (next === 0) {
      this.poolReservations.delete(poolKey);
    } else {
      this.poolReservations.set(poolKey, next);
    }
  }

  public resolvePrecision(backend: BackendDescriptor, workload: WorkloadProfile): Precision | undefined {
    if (backend.supportedPrecisions.includes(workload.preferredPrecision)) {
      return workload.preferredPrecision;
    }
    for (const p of workload.fallbackPrecisions) {
      if (backend.supportedPrecisions.includes(p)) {
        return p;
      }
    }
    return undefined;
  }

  public isCompatible(backend: BackendDescriptor, workload: WorkloadProfile): boolean {
    if (backend.kind === "cpu" && !workload.allowCpuFallback) {
      return false;
    }
    if (workload.dynamicShapes && !backend.supportsDynamicShapes) {
      return false;
    }
    for (const op of workload.requiredOps) {
      if (!backend.supportedOps.includes(op)) {
        return false;
      }
    }
    if (this.resolvePrecision(backend, workload) === undefined) {
      return false;
    }
    if (this.getAvailableMemoryBytes(backend.backendId) < workload.estimatedMemoryBytes) {
      return false;
    }
    return true;
  }
}
