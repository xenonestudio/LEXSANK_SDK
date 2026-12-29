// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type {
  SnapshotRecord,
  SyncAck,
  SyncDeltaBatch,
  SyncMutation
} from "./contracts.js";
import type { SyncError } from "./errors.js";

export interface StateLogPort {
  appendIfExpected(
    mutation: SyncMutation,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly appliedRevision: number }, SyncError>>;

  readSince(
    streamId: string,
    afterCursor: string | undefined,
    limit: number,
    ctx: ExecutionContext
  ): Promise<Result<SyncDeltaBatch, SyncError>>;
}

export interface SyncTransportPort {
  pushDeltas(
    batch: SyncDeltaBatch,
    ctx: ExecutionContext
  ): Promise<Result<SyncAck, SyncError>>;

  pullDeltas(
    streamId: string,
    sinceCursor: string | undefined,
    limit: number,
    ctx: ExecutionContext
  ): Promise<Result<SyncDeltaBatch, SyncError>>;
}

export interface LeasePort {
  acquireOrRenew(
    streamId: string,
    nodeId: string,
    ttlMs: number,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly fencingToken: bigint; readonly expiresAtMs: number }, SyncError>>;
}

export interface SnapshotPort<TState = unknown> {
  saveSnapshot(
    streamId: string,
    revision: number,
    stateHashHex: string,
    state: TState,
    ctx: ExecutionContext
  ): Promise<Result<void, SyncError>>;

  loadLatestSnapshot(
    streamId: string,
    ctx: ExecutionContext
  ): Promise<Result<SnapshotRecord<TState> | undefined, SyncError>>;
}
