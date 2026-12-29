// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { StoreError } from "./errors.js";

export interface StorePerformanceBounds {
  readonly maxRecordBytes: number;
  readonly maxBatchOps: number;
  readonly maxQueryLimit: number;
  readonly walFlushIntervalMs: number;
  readonly queryTimeoutMs: number;
}

export const DEFAULT_STORE_BOUNDS: StorePerformanceBounds = {
  maxRecordBytes: 1_048_576,
  maxBatchOps: 500,
  maxQueryLimit: 1_000,
  walFlushIntervalMs: 100,
  queryTimeoutMs: 2_000
};

export interface StoreOptions {
  readonly clock?: ClockProvider;
  readonly limits?: Partial<StorePerformanceBounds>;
  readonly signal?: AbortSignal;
}

export interface StoreRecord<T = unknown> {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly etag: string;
  readonly data: T;
}

export interface WalEntry {
  readonly seq: number;
  readonly op: "PUT" | "DELETE";
  readonly collection: string;
  readonly recordId: string;
  readonly version: number;
  readonly atIso: string;
}

export interface OutboxRecord<TPayload = unknown> {
  readonly outboxId: string;
  readonly topic: string;
  readonly payload: TPayload;
  readonly createdAt: string;
  readonly delivered: boolean;
}

export type StoreIndexProjector<T = unknown> = (data: T) => string | number | boolean | null;

export interface StoreTransaction {
  put<T>(
    collection: string,
    id: string,
    data: T,
    expectedVersion?: number
  ): Promise<Result<StoreRecord<T>, StoreError>>;
  delete(
    collection: string,
    id: string,
    expectedVersion: number
  ): Promise<Result<void, StoreError>>;
  emitOutbox<TPayload>(
    topic: string,
    payload: TPayload
  ): Result<OutboxRecord<TPayload>, StoreError>;
}
