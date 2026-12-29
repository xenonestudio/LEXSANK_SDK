// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { CoordinationError } from "./errors.js";

export type NodeId = string;
export type ResourceKey = string;
export type FencingToken = bigint;

export interface Lease {
  readonly resourceKey: ResourceKey;
  readonly ownerId: NodeId;
  readonly fencingToken: FencingToken;
  readonly acquiredAtMs: number;
  readonly expiresAtMs: number;
}

export interface LockAcquireInput {
  readonly resourceKey: ResourceKey;
  readonly ownerId: NodeId;
  readonly ttlMs: number;
}

export interface LockRenewInput {
  readonly lease: Lease;
  readonly ttlMs: number;
}

export interface DistributedLockProvider {
  acquire(input: LockAcquireInput, ctx: ExecutionContext): Promise<Result<Lease, CoordinationError>>;
  renew(input: LockRenewInput, ctx: ExecutionContext): Promise<Result<Lease, CoordinationError>>;
  release(lease: Lease, ctx: ExecutionContext): Promise<Result<void, CoordinationError>>;
  isHeld(resourceKey: ResourceKey, ctx: ExecutionContext): Promise<Result<boolean, CoordinationError>>;
}

export type LeaderRole = "FOLLOWER" | "CANDIDATE" | "LEADER";

export interface ElectionSnapshot {
  readonly electionGroup: string;
  readonly nodeId: NodeId;
  readonly role: LeaderRole;
  readonly term: bigint;
  readonly leaderId?: NodeId;
  readonly leaseExpiresAtMs?: number;
}

export interface LeaderElector {
  getSnapshot(): ElectionSnapshot;
  tryAcquireLeadership(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
  sendHeartbeat(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
  stepDown(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
}

export interface ConsensusProposal<T = unknown> {
  readonly proposalId: string;
  readonly term: bigint;
  readonly proposerId: NodeId;
  readonly payload: T;
  readonly payloadDigestHex: string;
}

export interface ConsensusVote {
  readonly proposalId: string;
  readonly term: bigint;
  readonly voterId: NodeId;
  readonly approved: boolean;
}

export interface ConsensusOutcome<T = unknown> {
  readonly proposalId: string;
  readonly term: bigint;
  readonly decided: boolean;
  readonly votesFor: number;
  readonly quorumRequired: number;
  readonly value?: T;
}

export interface ConsensusTransport {
  requestVotes<T>(
    proposal: ConsensusProposal<T>,
    ctx: ExecutionContext
  ): Promise<Result<readonly ConsensusVote[], CoordinationError>>;
}
