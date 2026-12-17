// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface CompartmentQuota {
  readonly maxEntries: number;
  readonly maxBytes: number;
  readonly defaultTtlMs: number;
}

interface StoredEntry {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly expiresAtMs: number;
  readonly meta?: Readonly<Record<string, unknown>>;
}

interface TenantCompartment {
  entries: Map<string, StoredEntry>;
  usedBytes: number;
  readonly quota: CompartmentQuota;
}

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === "object") {
    if (seen.has(value as object)) return value;
    seen.add(value as object);
    if (!Object.isFrozen(value)) {
      Object.freeze(value);
      for (const key of Object.keys(value as Record<string, unknown>)) {
        deepFreeze((value as Record<string, unknown>)[key], seen);
      }
    }
  }
  return value;
}

const DEFAULT_QUOTA: CompartmentQuota = Object.freeze({
  maxEntries: 512,
  maxBytes: 16 * 1024 * 1024,
  defaultTtlMs: 15 * 60_000,
});

export class MemoryIsolationBoundary {
  readonly #compartments = new Map<TenantId, TenantCompartment>();
  readonly #clock: ClockProvider;
  readonly #defaultQuota: CompartmentQuota;

  constructor(clock?: ClockProvider, defaultQuota: CompartmentQuota = DEFAULT_QUOTA) {
    this.#clock = clock ?? new SystemClock();
    this.#defaultQuota = deepFreeze({ ...defaultQuota });
  }

  public putBytes(
    tenantId: TenantId,
    key: string,
    source: Uint8Array,
    options?: { ttlMs?: number; meta?: Record<string, unknown>; quota?: CompartmentQuota }
  ): Result<void, SecurityError> {
    this.sweepExpired(tenantId);
    let comp = this.#compartments.get(tenantId);
    if (!comp) {
      comp = {
        entries: new Map(),
        usedBytes: 0,
        quota: deepFreeze({ ...(options?.quota ?? this.#defaultQuota) }),
      };
      this.#compartments.set(tenantId, comp);
    }

    const existing = comp.entries.get(key);
    const projectedEntries = existing ? comp.entries.size : comp.entries.size + 1;
    const projectedBytes = comp.usedBytes - (existing?.bytes.byteLength ?? 0) + source.byteLength;

    if (projectedEntries > comp.quota.maxEntries || projectedBytes > comp.quota.maxBytes) {
      return err(
        new SecurityError(
          "QUOTA_EXCEEDED",
          `Cuota de memoria excedida para tenant ${tenantId}.`,
          429
        )
      );
    }

    if (existing) {
      zeroize(existing.bytes);
      comp.usedBytes -= existing.bytes.byteLength;
    }

    const isolatedCopy = Uint8Array.from(source);
    const rawTtl = options?.ttlMs ?? comp.quota.defaultTtlMs;
    const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : comp.quota.defaultTtlMs;
    comp.entries.set(key, {
      key,
      bytes: isolatedCopy,
      expiresAtMs: this.#clock.nowMs() + ttlMs,
      ...(options?.meta ? { meta: deepFreeze({ ...options.meta }) } : {}),
    });
    comp.usedBytes += isolatedCopy.byteLength;
    return ok(undefined);
  }

  public readBytes(tenantId: TenantId, key: string): Result<Uint8Array, SecurityError> {
    this.sweepExpired(tenantId);
    const comp = this.#compartments.get(tenantId);
    const entry = comp?.entries.get(key);
    if (!entry) {
      return err(
        new SecurityError(
          "COMPARTMENT_NOT_FOUND",
          `Entrada ${key} no encontrada en compartimento de ${tenantId}.`,
          404
        )
      );
    }
    return ok(Uint8Array.from(entry.bytes));
  }

  public sweepExpired(tenantId?: TenantId): number {
    const nowMs = this.#clock.nowMs();
    let evicted = 0;
    const targets = tenantId ? [tenantId] : Array.from(this.#compartments.keys());
    for (const id of targets) {
      const comp = this.#compartments.get(id);
      if (!comp) continue;
      for (const [k, entry] of comp.entries.entries()) {
        if (entry.expiresAtMs <= nowMs) {
          zeroize(entry.bytes);
          comp.usedBytes -= entry.bytes.byteLength;
          comp.entries.delete(k);
          evicted++;
        }
      }
    }
    return evicted;
  }

  public evictAndZeroizeCompartment(tenantId: TenantId): number {
    const comp = this.#compartments.get(tenantId);
    if (!comp) return 0;
    let count = 0;
    for (const entry of comp.entries.values()) {
      zeroize(entry.bytes);
      count++;
    }
    comp.entries.clear();
    comp.usedBytes = 0;
    this.#compartments.delete(tenantId);
    return count;
  }
}
