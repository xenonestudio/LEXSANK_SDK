// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ClockProvider } from "@lexsank/core-time";

export type StreamBackpressurePolicy =
  | "block"
  | "drop-oldest"
  | "drop-newest"
  | "error";

export interface StreamPerformanceBounds {
  readonly defaultHighWaterMark: number;
  readonly defaultLowWaterMark: number;
  readonly maxSubscribers: number;
  readonly maxChunkBytes: number;
  readonly flushTimeoutMs: number;
}

export const DEFAULT_STREAM_BOUNDS: StreamPerformanceBounds = {
  defaultHighWaterMark: 256,
  defaultLowWaterMark: 64,
  maxSubscribers: 64,
  maxChunkBytes: 262_144,
  flushTimeoutMs: 1_000
};

export interface StreamChunk<T = unknown> {
  readonly seq: number;
  readonly timestamp: string;
  readonly payload: T;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface StreamStats {
  readonly produced: number;
  readonly consumed: number;
  readonly dropped: number;
  readonly buffered: number;
}

export interface StreamRuntimeOptions {
  readonly clock?: ClockProvider;
  readonly limits?: Partial<StreamPerformanceBounds>;
  readonly signal?: AbortSignal;
}

export type StreamOperator<TIn, TOut> = (
  source: AsyncIterable<StreamChunk<TIn>>,
  signal?: AbortSignal
) => AsyncIterable<StreamChunk<TOut>>;

export interface StreamSubscription {
  readonly active: boolean;
  unsubscribe(): Promise<void>;
}
