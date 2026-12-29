// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { HlcStamp } from "@lexsank/core-time";

export type { HlcStamp } from "@lexsank/core-time";

export type VersionVector = Readonly<Record<string, number>>;
export type CausalRelation = "equal" | "before" | "after" | "concurrent";

export interface SyncMutation<TPayload = unknown> {
  readonly mutationId: string;
  readonly tenantId: string;
  readonly streamId: string;
  readonly entityKey: string;
  readonly idempotencyKey: string;
  readonly expectedRevision: number;
  readonly fencingToken: bigint;
  readonly hlc: HlcStamp;
  readonly versionVector: VersionVector;
  readonly payload: TPayload;
  readonly payloadHashHex: string;
}

export interface SyncDeltaBatch<TPayload = unknown> {
  readonly streamId: string;
  readonly tenantId: string;
  readonly mutations: readonly SyncMutation<TPayload>[];
  readonly nextCursor?: string;
  readonly hasMore: boolean;
}

export interface SyncAck {
  readonly streamId: string;
  readonly acceptedMutationIds: readonly string[];
  readonly rejectedMutationIds: readonly string[];
  readonly latestRevision: number;
}

export interface SyncConflict<TPayload = unknown> {
  readonly entityKey: string;
  readonly local: SyncMutation<TPayload>;
  readonly remote: SyncMutation<TPayload>;
}

export interface SnapshotRecord<TState = unknown> {
  readonly streamId: string;
  readonly revision: number;
  readonly stateHashHex: string;
  readonly state: TState;
}
