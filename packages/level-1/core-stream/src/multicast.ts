// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { StreamError } from "./errors.js";
import {
  DEFAULT_STREAM_BOUNDS,
  type StreamChunk,
  type StreamStats,
  type StreamSubscription
} from "./types.js";

export type ChunkListener<T> = (chunk: StreamChunk<T>) => void | Promise<void>;

export interface StreamMulticastOptions {
  readonly clock?: ClockProvider;
  readonly maxSubscribers?: number;
  readonly highWaterMark?: number;
}

export class StreamMulticast<T> {
  private readonly clock: ClockProvider;
  private readonly maxSubscribers: number;
  private readonly listeners = new Set<ChunkListener<T>>();
  private seq = 0;
  private produced = 0;
  private consumed = 0;
  private dropped = 0;
  private closed = false;

  public constructor(options?: StreamMulticastOptions) {
    this.clock = options?.clock ?? new SystemClock();
    this.maxSubscribers = Math.max(1, options?.maxSubscribers ?? DEFAULT_STREAM_BOUNDS.maxSubscribers);
  }

  public get subscriberCount(): number {
    return this.listeners.size;
  }

  public stats(): StreamStats {
    return {
      produced: this.produced,
      consumed: this.consumed,
      dropped: this.dropped,
      buffered: 0
    };
  }

  public subscribe(listener: ChunkListener<T>): Result<StreamSubscription, StreamError> {
    if (this.closed) {
      return err(new StreamError("STREAM_CLOSED", "Cannot subscribe to closed StreamMulticast", 409));
    }
    if (this.listeners.size >= this.maxSubscribers) {
      return err(
        new StreamError(
          "MAX_SUBSCRIBERS_EXCEEDED",
          `Subscriber limit (${this.maxSubscribers}) reached`,
          429
        )
      );
    }
    this.listeners.add(listener);
    let active = true;
    return ok({
      get active(): boolean {
        return active;
      },
      unsubscribe: async (): Promise<void> => {
        active = false;
        this.listeners.delete(listener);
      }
    });
  }

  public async publish(
    payload: T,
    meta?: Readonly<Record<string, unknown>>
  ): Promise<Result<StreamChunk<T>, StreamError>> {
    if (this.closed) {
      return err(new StreamError("STREAM_CLOSED", "StreamMulticast is closed", 409));
    }
    const chunk: StreamChunk<T> = {
      seq: this.seq++,
      timestamp: this.clock.nowIso(),
      payload,
      ...(meta ? { meta } : {})
    };
    this.produced += 1;

    for (const listener of [...this.listeners]) {
      try {
        await listener(chunk);
        this.consumed += 1;
      } catch {
        // Isolate subscriber errors so healthy consumers keep receiving chunks
        this.dropped += 1;
      }
    }
    return ok(chunk);
  }

  public close(): void {
    this.closed = true;
    this.listeners.clear();
  }
}
