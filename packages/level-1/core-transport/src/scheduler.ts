// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  encodeMuxFrame,
  MUX_FLAG_CONTROL,
  MUX_FLAG_FIN,
  MUX_FRAME_VERSION,
  MUX_HEADER_BYTES,
  type MuxError,
  type MuxPriority
} from "./mux-frame.js";

export interface ChannelConfig {
  readonly channelId: number;
  readonly priority: MuxPriority;
  readonly weight?: number;
  readonly initialSendCredits?: number;
}

interface QueuedMessage {
  readonly messageId: number;
  readonly payload: Uint8Array;
  readonly flags: number;
  offset: number;
  fragmentIndex: number;
}

interface ChannelState {
  readonly channelId: number;
  readonly priority: MuxPriority;
  readonly weight: number;
  deficitCounter: number;
  sendCredits: number;
  queuedBytes: number;
  nextMessageId: number;
  readonly queue: QueuedMessage[];
}

export interface SchedulerOptions {
  readonly maxFrameBytes?: number;
  readonly baseQuantumBytes?: number;
  readonly defaultInitialCredits?: number;
  readonly maxQueuedBytesPerChannel?: number;
}

export class MultiplexedChannelScheduler {
  private readonly maxPayloadBytes: number;
  private readonly baseQuantumBytes: number;
  private readonly defaultInitialCredits: number;
  private readonly maxQueuedBytesPerChannel: number;
  private readonly channels = new Map<number, ChannelState>();
  private readonly rings: [number[], number[], number[], number[]] = [[], [], [], []];
  private readonly ringCursor: [number, number, number, number] = [0, 0, 0, 0];

  public constructor(options?: SchedulerOptions) {
    const maxFrame = Math.max(MUX_HEADER_BYTES + 1, Math.min(65_535 + MUX_HEADER_BYTES, options?.maxFrameBytes ?? 16_384));
    this.maxPayloadBytes = maxFrame - MUX_HEADER_BYTES;
    this.baseQuantumBytes = Math.max(64, options?.baseQuantumBytes ?? 1024);
    this.defaultInitialCredits = Math.max(1, options?.defaultInitialCredits ?? 65_536);
    this.maxQueuedBytesPerChannel = Math.max(1024, options?.maxQueuedBytesPerChannel ?? 4_194_304);
  }

  public registerChannel(config: ChannelConfig): void {
    if (this.channels.has(config.channelId)) return;
    const state: ChannelState = {
      channelId: config.channelId,
      priority: config.priority,
      weight: Math.max(1, Math.floor(config.weight ?? 1)),
      deficitCounter: 0,
      sendCredits: Math.max(0, Math.floor(config.initialSendCredits ?? this.defaultInitialCredits)),
      queuedBytes: 0,
      nextMessageId: 0,
      queue: []
    };
    this.channels.set(config.channelId, state);
    this.rings[config.priority].push(config.channelId);
  }

  public closeChannel(channelId: number): boolean {
    const ch = this.channels.get(channelId);
    if (!ch) return false;
    this.channels.delete(channelId);
    const ring = this.rings[ch.priority];
    const idx = ring.indexOf(channelId);
    if (idx >= 0) {
      ring.splice(idx, 1);
      if (this.ringCursor[ch.priority] >= ring.length) {
        this.ringCursor[ch.priority] = 0;
      }
    }
    return true;
  }

  public grantCredits(channelId: number, grantedBytes: number): Result<number, MuxError> {
    const ch = this.channels.get(channelId);
    if (!ch) return err({ code: "UNKNOWN_CHANNEL", message: `Unknown channel ${channelId}` });
    if (grantedBytes > 0) {
      ch.sendCredits += Math.floor(grantedBytes);
    }
    return ok(ch.sendCredits);
  }

  public getSendCredits(channelId: number): number {
    return this.channels.get(channelId)?.sendCredits ?? 0;
  }

  public enqueue(
    channelId: number,
    payload: Uint8Array,
    context?: ExecutionContext,
    flags = 0
  ): Result<number, MuxError> {
    if (context) {
      const check = assertActiveContext(context);
      if (!check.ok) return err({ code: "CONTEXT_ABORTED", message: check.error.message });
    }
    const ch = this.channels.get(channelId);
    if (!ch) return err({ code: "UNKNOWN_CHANNEL", message: `Unknown channel ${channelId}` });
    if (ch.queuedBytes + payload.byteLength > this.maxQueuedBytesPerChannel) {
      return err({
        code: "QUEUE_OVERFLOW",
        message: `Channel ${channelId} queue overflow (${ch.queuedBytes + payload.byteLength} > ${this.maxQueuedBytesPerChannel})`
      });
    }

    const messageId = ch.nextMessageId;
    ch.nextMessageId = (ch.nextMessageId + 1) & 0xffff;
    const effectiveFlags = ch.priority === 0 ? flags | MUX_FLAG_CONTROL : flags;

    ch.queue.push({
      messageId,
      payload,
      flags: effectiveFlags,
      offset: 0,
      fragmentIndex: 0
    });
    ch.queuedBytes += payload.byteLength;
    return ok(messageId);
  }

  public nextFrame(context?: ExecutionContext): Result<Uint8Array | null, MuxError> {
    if (context) {
      const check = assertActiveContext(context);
      if (!check.ok) return err({ code: "CONTEXT_ABORTED", message: check.error.message });
    }

    for (let prio = 0 as MuxPriority; prio <= 3; prio = (prio + 1) as MuxPriority) {
      const ring = this.rings[prio];
      if (ring.length === 0) continue;

      const count = ring.length;
      for (let step = 0; step < count; step++) {
        const idx = (this.ringCursor[prio] + step) % count;
        const channelId = ring[idx]!;
        const ch = this.channels.get(channelId);
        if (!ch || ch.queue.length === 0 || ch.sendCredits <= 0) {
          if (ch && ch.queue.length === 0) ch.deficitCounter = 0;
          continue;
        }

        const quantum = ch.weight * this.baseQuantumBytes;
        if (ch.deficitCounter < quantum) {
          ch.deficitCounter += quantum;
        }

        const msg = ch.queue[0]!;
        const remainingInMsg = msg.payload.byteLength - msg.offset;
        const budget = Math.min(ch.deficitCounter, ch.sendCredits, this.maxPayloadBytes);
        if (budget <= 0 && remainingInMsg > 0) continue;

        const chunkLen = Math.min(remainingInMsg, budget);
        const chunk = msg.payload.subarray(msg.offset, msg.offset + chunkLen);
        const isFin = msg.offset + chunkLen >= msg.payload.byteLength;
        const frameFlags = isFin ? msg.flags | MUX_FLAG_FIN : msg.flags & ~MUX_FLAG_FIN;

        const encoded = encodeMuxFrame({
          header: {
            version: MUX_FRAME_VERSION,
            flags: frameFlags,
            channelId: ch.channelId,
            messageId: msg.messageId,
            fragmentIndex: msg.fragmentIndex,
            payloadLength: chunk.byteLength,
            priority: ch.priority
          },
          payload: chunk
        });
        if (!encoded.ok) return encoded;

        msg.offset += chunkLen;
        msg.fragmentIndex = (msg.fragmentIndex + 1) & 0xffff;
        ch.deficitCounter = Math.max(0, ch.deficitCounter - chunkLen);
        ch.sendCredits = Math.max(0, ch.sendCredits - chunkLen);
        ch.queuedBytes = Math.max(0, ch.queuedBytes - chunkLen);

        if (isFin) {
          ch.queue.shift();
          if (ch.queue.length === 0) {
            ch.deficitCounter = 0;
          }
        }

        // Advance cursor when deficit exhausted or queue emptied so DWRR rotates fairly
        if (ch.deficitCounter === 0 || ch.queue.length === 0 || ch.sendCredits === 0) {
          this.ringCursor[prio] = (idx + 1) % count;
        } else {
          this.ringCursor[prio] = idx;
        }

        return ok(encoded.value);
      }
    }

    return ok(null);
  }
}
