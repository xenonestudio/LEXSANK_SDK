// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { decodeMuxFrame, MUX_FLAG_FIN, type MuxError, type MuxPriority } from "./mux-frame.js";

export interface ReassembledMessage {
  readonly channelId: number;
  readonly messageId: number;
  readonly priority: MuxPriority;
  readonly flags: number;
  readonly payload: Uint8Array;
}

interface PartialAssembly {
  readonly channelId: number;
  readonly messageId: number;
  readonly priority: MuxPriority;
  readonly createdAtMs: number;
  expectedIndex: number;
  totalBytes: number;
  readonly chunks: Uint8Array[];
}

export interface ReassemblerOptions {
  readonly maxReassemblyBufferBytes?: number;
  readonly maxPartialMessages?: number;
  readonly reassemblyTtlMs?: number;
  readonly clock?: ClockProvider;
}

export class FrameReassembler {
  private readonly maxBufferBytes: number;
  private readonly maxPartialMessages: number;
  private readonly ttlMs: number;
  private readonly clock: ClockProvider;
  private readonly partials = new Map<string, PartialAssembly>();
  private inFlightBytes = 0;

  public constructor(options?: ReassemblerOptions) {
    this.maxBufferBytes = Math.max(1024, options?.maxReassemblyBufferBytes ?? 4_194_304);
    this.maxPartialMessages = Math.max(16, options?.maxPartialMessages ?? 1024);
    this.ttlMs = Math.max(100, options?.reassemblyTtlMs ?? 30_000);
    this.clock = options?.clock ?? new SystemClock();
  }

  public get currentInFlightBytes(): number {
    return this.inFlightBytes;
  }

  public pruneExpired(): number {
    const now = this.clock.nowMs();
    let purged = 0;
    for (const [key, entry] of this.partials.entries()) {
      if (now - entry.createdAtMs >= this.ttlMs) {
        this.inFlightBytes = Math.max(0, this.inFlightBytes - entry.totalBytes);
        this.partials.delete(key);
        purged += 1;
      } else {
        // Partials are inserted chronologically with uniform TTL -> stop at first non-expired entry (O(1) amortized)
        break;
      }
    }
    return purged;
  }

  public ingest(frameBytes: Uint8Array): Result<ReassembledMessage | null, MuxError> {
    this.pruneExpired();

    const decoded = decodeMuxFrame(frameBytes);
    if (!decoded.ok) return decoded;

    const { header, payload } = decoded.value;
    const isFin = (header.flags & MUX_FLAG_FIN) !== 0;
    const key = `${header.channelId}:${header.messageId}`;

    // Single-fragment fast path
    if (header.fragmentIndex === 0 && isFin && !this.partials.has(key)) {
      return ok({
        channelId: header.channelId,
        messageId: header.messageId,
        priority: header.priority,
        flags: header.flags,
        payload: new Uint8Array(payload)
      });
    }

    let entry = this.partials.get(key);
    if (!entry) {
      if (header.fragmentIndex !== 0) {
        return err({
          code: "OUT_OF_ORDER_FRAGMENT",
          message: `Expected fragmentIndex 0 for ${key}, got ${header.fragmentIndex}`
        });
      }
      if (this.partials.size >= this.maxPartialMessages) {
        return err({
          code: "REASSEMBLY_BUFFER_EXCEEDED",
          message: `Max concurrent partial messages reached (${this.maxPartialMessages})`
        });
      }
      entry = {
        channelId: header.channelId,
        messageId: header.messageId,
        priority: header.priority,
        createdAtMs: this.clock.nowMs(),
        expectedIndex: 0,
        totalBytes: 0,
        chunks: []
      };
      this.partials.set(key, entry);
    }

    if (header.fragmentIndex !== entry.expectedIndex) {
      this.inFlightBytes = Math.max(0, this.inFlightBytes - entry.totalBytes);
      this.partials.delete(key);
      return err({
        code: "OUT_OF_ORDER_FRAGMENT",
        message: `Out-of-order fragment for ${key}: expected ${entry.expectedIndex}, got ${header.fragmentIndex}`
      });
    }

    if (this.inFlightBytes + payload.byteLength > this.maxBufferBytes) {
      return err({
        code: "REASSEMBLY_BUFFER_EXCEEDED",
        message: `Reassembly buffer exceeded (${this.inFlightBytes + payload.byteLength} > ${this.maxBufferBytes})`
      });
    }

    const copy = new Uint8Array(payload);
    entry.chunks.push(copy);
    entry.totalBytes += copy.byteLength;
    entry.expectedIndex = (entry.expectedIndex + 1) & 0xffff;
    this.inFlightBytes += copy.byteLength;

    if (!isFin) {
      return ok(null);
    }

    // Complete message: assemble and release in-flight accounting
    const full = new Uint8Array(entry.totalBytes);
    let offset = 0;
    for (const chunk of entry.chunks) {
      full.set(chunk, offset);
      offset += chunk.byteLength;
    }

    this.inFlightBytes = Math.max(0, this.inFlightBytes - entry.totalBytes);
    this.partials.delete(key);

    return ok({
      channelId: entry.channelId,
      messageId: entry.messageId,
      priority: entry.priority,
      flags: header.flags,
      payload: full
    });
  }
}
