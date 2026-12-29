// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { StreamChunk, StreamOperator } from "./types.js";

export async function* createChunkStream<T>(
  values: Iterable<T> | AsyncIterable<T>,
  clock: ClockProvider = new SystemClock(),
  signal?: AbortSignal
): AsyncIterable<StreamChunk<T>> {
  let seq = 0;
  for await (const value of values) {
    if (signal?.aborted) return;
    yield {
      seq: seq++,
      timestamp: clock.nowIso(),
      payload: value
    };
  }
}

export function mapStream<TIn, TOut>(fn: (payload: TIn, seq: number) => TOut): StreamOperator<TIn, TOut> {
  return async function* (source, signal) {
    for await (const chunk of source) {
      if (signal?.aborted) return;
      yield {
        seq: chunk.seq,
        timestamp: chunk.timestamp,
        payload: fn(chunk.payload, chunk.seq),
        ...(chunk.meta ? { meta: chunk.meta } : {})
      };
    }
  };
}

export function filterStream<T>(predicate: (payload: T, seq: number) => boolean): StreamOperator<T, T> {
  return async function* (source, signal) {
    for await (const chunk of source) {
      if (signal?.aborted) return;
      if (predicate(chunk.payload, chunk.seq)) {
        yield chunk;
      }
    }
  };
}

export function batchStream<T>(size: number): StreamOperator<T, readonly T[]> {
  const safeSize = Math.max(1, Math.floor(size));
  return async function* (source, signal) {
    let bucket: T[] = [];
    let lastTimestamp = "";
    let batchSeq = 0;
    for await (const chunk of source) {
      if (signal?.aborted) return;
      bucket.push(chunk.payload);
      lastTimestamp = chunk.timestamp;
      if (bucket.length >= safeSize) {
        yield { seq: batchSeq++, timestamp: lastTimestamp, payload: bucket };
        bucket = [];
      }
    }
    if (bucket.length > 0 && !signal?.aborted) {
      yield { seq: batchSeq++, timestamp: lastTimestamp, payload: bucket };
    }
  };
}

export function takeStream<T>(count: number): StreamOperator<T, T> {
  const max = Math.max(0, Math.floor(count));
  return async function* (source, signal) {
    if (max === 0) return;
    let emitted = 0;
    for await (const chunk of source) {
      if (signal?.aborted) return;
      yield chunk;
      emitted += 1;
      if (emitted >= max) return;
    }
  };
}
