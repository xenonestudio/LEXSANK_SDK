// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { CoordinationError } from "./errors.js";
import type {
  DistributedLockProvider,
  FencingToken,
  Lease,
  LockAcquireInput,
  LockRenewInput,
  ResourceKey
} from "./types.js";

export function validateFencingToken(
  incoming: FencingToken,
  minimumAccepted: FencingToken
): Result<FencingToken, CoordinationError> {
  if (incoming < minimumAccepted) {
    return err(
      new CoordinationError(
        "FENCING_TOKEN_STALE",
        `Fencing token ${incoming.toString()} is older than ${minimumAccepted.toString()}`
      )
    );
  }
  return ok(incoming);
}

export class InMemoryLockProvider implements DistributedLockProvider {
  private readonly clock: ClockProvider;
  private readonly maxLocks: number;
  private readonly locks = new Map<string, Lease>();
  private nextToken: bigint = 1n;

  public constructor(options?: { readonly clock?: ClockProvider; readonly maxLocks?: number }) {
    this.clock = options?.clock ?? new SystemClock();
    this.maxLocks = Math.max(1, options?.maxLocks ?? 2048);
  }

  private scopedKey(tenantId: string, resourceKey: ResourceKey): string {
    return `${tenantId}::${resourceKey}`;
  }

  private pruneIfExpired(key: string, nowMs: number): void {
    const existing = this.locks.get(key);
    if (existing && nowMs >= existing.expiresAtMs) {
      this.locks.delete(key);
    }
  }

  public async acquire(
    input: LockAcquireInput,
    ctx: ExecutionContext
  ): Promise<Result<Lease, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));
    if (!input.resourceKey.trim() || !input.ownerId.trim() || !Number.isFinite(input.ttlMs) || input.ttlMs <= 0) {
      return err(new CoordinationError("INVALID_ARGUMENT", "Invalid lock acquire arguments"));
    }

    const nowMs = this.clock.nowMs();
    const key = this.scopedKey(ctx.tenantId, input.resourceKey);
    this.pruneIfExpired(key, nowMs);

    const existing = this.locks.get(key);
    if (existing) {
      return err(
        new CoordinationError("LOCK_ALREADY_HELD", `Resource ${input.resourceKey} is already locked`)
      );
    }
    if (this.locks.size >= this.maxLocks) {
      return err(
        new CoordinationError("CAPACITY_EXCEEDED", `Lock table capacity (${this.maxLocks}) exceeded`)
      );
    }

    const lease: Lease = {
      resourceKey: input.resourceKey,
      ownerId: input.ownerId,
      fencingToken: this.nextToken++,
      acquiredAtMs: nowMs,
      expiresAtMs: nowMs + input.ttlMs
    };
    this.locks.set(key, lease);
    return ok(lease);
  }

  public async renew(
    input: LockRenewInput,
    ctx: ExecutionContext
  ): Promise<Result<Lease, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));
    if (!Number.isFinite(input.ttlMs) || input.ttlMs <= 0) {
      return err(new CoordinationError("INVALID_ARGUMENT", "Invalid renew ttlMs"));
    }

    const nowMs = this.clock.nowMs();
    const key = this.scopedKey(ctx.tenantId, input.lease.resourceKey);
    const existing = this.locks.get(key);
    if (!existing || nowMs >= existing.expiresAtMs) {
      this.locks.delete(key);
      return err(new CoordinationError("LEASE_EXPIRED", "Lease has expired"));
    }
    if (existing.ownerId !== input.lease.ownerId) {
      return err(new CoordinationError("LOCK_NOT_OWNED", "Lease is owned by a different node"));
    }
    const tokenCheck = validateFencingToken(input.lease.fencingToken, existing.fencingToken);
    if (!tokenCheck.ok) return tokenCheck;

    const renewed: Lease = {
      ...existing,
      expiresAtMs: nowMs + input.ttlMs
    };
    this.locks.set(key, renewed);
    return ok(renewed);
  }

  public async release(lease: Lease, ctx: ExecutionContext): Promise<Result<void, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));

    const key = this.scopedKey(ctx.tenantId, lease.resourceKey);
    const existing = this.locks.get(key);
    if (!existing) return ok(undefined);
    if (existing.ownerId !== lease.ownerId || existing.fencingToken !== lease.fencingToken) {
      return err(new CoordinationError("LOCK_NOT_OWNED", "Cannot release lock held by another owner or token"));
    }
    this.locks.delete(key);
    return ok(undefined);
  }

  public async isHeld(
    resourceKey: ResourceKey,
    ctx: ExecutionContext
  ): Promise<Result<boolean, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));

    const key = this.scopedKey(ctx.tenantId, resourceKey);
    this.pruneIfExpired(key, this.clock.nowMs());
    return ok(this.locks.has(key));
  }
}
