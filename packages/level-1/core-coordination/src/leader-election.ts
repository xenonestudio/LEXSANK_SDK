// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { CoordinationError } from "./errors.js";
import type {
  DistributedLockProvider,
  ElectionSnapshot,
  LeaderElector,
  LeaderRole,
  Lease,
  NodeId
} from "./types.js";

export interface TermLeaderElectorOptions {
  readonly electionGroup: string;
  readonly nodeId: NodeId;
  readonly leaseTtlMs: number;
  readonly lockProvider: DistributedLockProvider;
  readonly clock?: ClockProvider;
}

export class TermLeaderElector implements LeaderElector {
  private readonly electionGroup: string;
  private readonly nodeId: NodeId;
  private readonly leaseTtlMs: number;
  private readonly lockProvider: DistributedLockProvider;
  private readonly clock: ClockProvider;
  private role: LeaderRole = "FOLLOWER";
  private term: bigint = 0n;
  private currentLease: Lease | undefined;

  public constructor(options: TermLeaderElectorOptions) {
    this.electionGroup = options.electionGroup;
    this.nodeId = options.nodeId;
    this.leaseTtlMs = Math.max(1, options.leaseTtlMs);
    this.lockProvider = options.lockProvider;
    this.clock = options.clock ?? new SystemClock();
  }

  public getSnapshot(): ElectionSnapshot {
    return {
      electionGroup: this.electionGroup,
      nodeId: this.nodeId,
      role: this.role,
      term: this.term,
      ...(this.role === "LEADER" ? { leaderId: this.nodeId } : {}),
      ...(this.currentLease ? { leaseExpiresAtMs: this.currentLease.expiresAtMs } : {})
    };
  }

  public observeTerm(remoteTerm: bigint): void {
    if (remoteTerm > this.term) {
      this.term = remoteTerm;
      this.role = "FOLLOWER";
      this.currentLease = undefined;
    }
  }

  public async tryAcquireLeadership(
    ctx: ExecutionContext
  ): Promise<Result<ElectionSnapshot, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));

    this.role = "CANDIDATE";
    this.term += 1n;
    const acq = await this.lockProvider.acquire(
      { resourceKey: `leader:${this.electionGroup}`, ownerId: this.nodeId, ttlMs: this.leaseTtlMs },
      ctx
    );
    if (!acq.ok) {
      this.role = "FOLLOWER";
      this.currentLease = undefined;
      return acq;
    }

    this.currentLease = acq.value;
    this.role = "LEADER";
    return ok(this.getSnapshot());
  }

  public async sendHeartbeat(
    ctx: ExecutionContext
  ): Promise<Result<ElectionSnapshot, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));
    if (this.role !== "LEADER" || !this.currentLease) {
      return err(new CoordinationError("LOCK_NOT_OWNED", "Node is not currently the leader"));
    }

    const renewed = await this.lockProvider.renew(
      { lease: this.currentLease, ttlMs: this.leaseTtlMs },
      ctx
    );
    if (!renewed.ok) {
      this.role = "FOLLOWER";
      this.currentLease = undefined;
      return renewed;
    }

    this.currentLease = renewed.value;
    return ok(this.getSnapshot());
  }

  public async stepDown(
    ctx: ExecutionContext
  ): Promise<Result<ElectionSnapshot, CoordinationError>> {
    const lease = this.currentLease;
    this.role = "FOLLOWER";
    this.currentLease = undefined;
    if (lease) {
      await this.lockProvider.release(lease, ctx);
    }
    return ok(this.getSnapshot());
  }
}
