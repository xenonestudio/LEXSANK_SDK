// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { ClockProvider } from "@lexsank/core-time";
import type { RawPolicyEngineOutput } from "./policy-runtime.js";
import type { TenantId } from "./tenant-partition.js";

export interface TenantCacheConfig {
  readonly maxEntriesPerTenant: number;
  readonly allowTtlMs: number;
  readonly denyTtlMs: number;
}

export interface CachedPolicyDecision {
  readonly key: string;
  readonly epoch: number;
  readonly output: RawPolicyEngineOutput;
  readonly expiresAtMs: number;
}

interface TenantBucket {
  epoch: number;
  entries: Map<string, CachedPolicyDecision>;
}

const DEFAULT_CACHE_CONFIG: TenantCacheConfig = Object.freeze({
  maxEntriesPerTenant: 256,
  allowTtlMs: 30_000,
  denyTtlMs: 5_000,
});

export class PerTenantPolicyDecisionCache {
  readonly #buckets = new Map<TenantId, TenantBucket>();
  readonly #clock: ClockProvider;
  readonly #config: TenantCacheConfig;

  constructor(clock?: ClockProvider, config: TenantCacheConfig = DEFAULT_CACHE_CONFIG) {
    this.#clock = clock ?? {
      nowMs: () => Date.now(),
      nowIso: () => new Date().toISOString(),
    };
    this.#config = config;
  }

  public get(tenantId: TenantId, key: string): RawPolicyEngineOutput | undefined {
    const bucket = this.#buckets.get(tenantId);
    if (!bucket) return undefined;
    const entry = bucket.entries.get(key);
    if (!entry) return undefined;
    if (entry.epoch !== bucket.epoch || entry.expiresAtMs <= this.#clock.nowMs()) {
      bucket.entries.delete(key);
      return undefined;
    }
    // Promocion LRU
    bucket.entries.delete(key);
    bucket.entries.set(key, entry);
    return entry.output;
  }

  public set(tenantId: TenantId, key: string, output: RawPolicyEngineOutput): void {
    let bucket = this.#buckets.get(tenantId);
    if (!bucket) {
      bucket = { epoch: 1, entries: new Map() };
      this.#buckets.set(tenantId, bucket);
    }

    if (bucket.entries.size >= this.#config.maxEntriesPerTenant && !bucket.entries.has(key)) {
      const oldestKey = bucket.entries.keys().next().value;
      if (oldestKey !== undefined) bucket.entries.delete(oldestKey);
    }

    const ttlMs = output.allow ? this.#config.allowTtlMs : this.#config.denyTtlMs;
    bucket.entries.set(key, {
      key,
      epoch: bucket.epoch,
      output,
      expiresAtMs: this.#clock.nowMs() + ttlMs,
    });
  }

  public invalidateTenant(tenantId: TenantId): number {
    const bucket = this.#buckets.get(tenantId);
    if (!bucket) return 0;
    bucket.epoch++;
    bucket.entries.clear();
    return bucket.epoch;
  }
}
