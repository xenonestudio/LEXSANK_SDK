// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import {
  decodeCreditGrantPayload,
  encodeCreditGrantPayload,
  MUX_FLAG_CONTROL,
  type MuxError,
  type MuxPriority
} from "./mux-frame.js";
import { FrameReassembler, type ReassembledMessage } from "./reassembler.js";
import { MultiplexedChannelScheduler, type ChannelConfig, type SchedulerOptions } from "./scheduler.js";

export const CONTROL_OPCODE_PING = 0x01;
export const CONTROL_OPCODE_PONG = 0x02;
export const CONTROL_OPCODE_CREDIT_GRANT = 0x03;
export const CONTROL_OPCODE_CHANNEL_OPEN = 0x04;
export const CONTROL_OPCODE_CHANNEL_CLOSE = 0x05;
export const CONTROL_OPCODE_GOAWAY = 0x06;

export type ControlMessage =
  | { readonly opcode: 0x01; readonly timestampMs: bigint; readonly nonce: number }
  | { readonly opcode: 0x02; readonly timestampMs: bigint; readonly nonce: number }
  | { readonly opcode: 0x03; readonly targetChannelId: number; readonly grantedBytes: number }
  | { readonly opcode: 0x04; readonly channelId: number; readonly priority: MuxPriority; readonly initialWindow: number }
  | { readonly opcode: 0x05; readonly channelId: number; readonly reasonCode: number }
  | { readonly opcode: 0x06; readonly lastProcessedMsgId: number; readonly reasonCode: number };

export function encodeControlMessage(msg: ControlMessage): Uint8Array {
  switch (msg.opcode) {
    case 0x01:
    case 0x02: {
      const buf = new Uint8Array(13);
      const v = new DataView(buf.buffer);
      v.setUint8(0, msg.opcode);
      v.setBigUint64(1, msg.timestampMs, false);
      v.setUint32(9, msg.nonce >>> 0, false);
      return buf;
    }
    case 0x03: {
      const buf = new Uint8Array(7);
      buf[0] = 0x03;
      buf.set(encodeCreditGrantPayload({ targetChannelId: msg.targetChannelId, grantedBytes: msg.grantedBytes }), 1);
      return buf;
    }
    case 0x04: {
      const buf = new Uint8Array(8);
      const v = new DataView(buf.buffer);
      v.setUint8(0, 0x04);
      v.setUint16(1, msg.channelId & 0xffff, false);
      v.setUint8(3, msg.priority);
      v.setUint32(4, msg.initialWindow >>> 0, false);
      return buf;
    }
    case 0x05:
    case 0x06: {
      const buf = new Uint8Array(5);
      const v = new DataView(buf.buffer);
      v.setUint8(0, msg.opcode);
      v.setUint16(1, (msg.opcode === 0x05 ? msg.channelId : msg.lastProcessedMsgId) & 0xffff, false);
      v.setUint16(3, msg.reasonCode & 0xffff, false);
      return buf;
    }
  }
}

export function decodeControlMessage(bytes: Uint8Array): Result<ControlMessage, MuxError> {
  if (bytes.byteLength < 1) return err({ code: "DECODE_FAILED", message: "Empty control message" });
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const opcode = v.getUint8(0);
  switch (opcode) {
    case 0x01:
    case 0x02:
      if (bytes.byteLength !== 13) return err({ code: "DECODE_FAILED", message: "Invalid PING/PONG length" });
      return ok({ opcode, timestampMs: v.getBigUint64(1, false), nonce: v.getUint32(9, false) });
    case 0x03: {
      const dec = decodeCreditGrantPayload(bytes.subarray(1));
      if (!dec.ok) return dec;
      return ok({ opcode: 0x03, targetChannelId: dec.value.targetChannelId, grantedBytes: dec.value.grantedBytes });
    }
    case 0x04:
      if (bytes.byteLength !== 8) return err({ code: "DECODE_FAILED", message: "Invalid CHANNEL_OPEN length" });
      return ok({
        opcode: 0x04,
        channelId: v.getUint16(1, false),
        priority: Math.min(3, v.getUint8(3)) as MuxPriority,
        initialWindow: v.getUint32(4, false)
      });
    case 0x05:
      if (bytes.byteLength !== 5) return err({ code: "DECODE_FAILED", message: "Invalid CHANNEL_CLOSE length" });
      return ok({ opcode: 0x05, channelId: v.getUint16(1, false), reasonCode: v.getUint16(3, false) });
    case 0x06:
      if (bytes.byteLength !== 5) return err({ code: "DECODE_FAILED", message: "Invalid GOAWAY length" });
      return ok({ opcode: 0x06, lastProcessedMsgId: v.getUint16(1, false), reasonCode: v.getUint16(3, false) });
    default:
      return err({ code: "DECODE_FAILED", message: `Unknown control opcode 0x${opcode.toString(16)}` });
  }
}

export interface RawDatagramPort {
  sendFrame(frame: Uint8Array): boolean;
  canSend(): boolean;
  close(reasonCode?: number): void;
}

export type SessionState = "CONNECTING" | "OPEN" | "DRAINING" | "CLOSED";

export interface FrameMeta {
  readonly channelId: number;
  readonly messageId: number;
  readonly priority: MuxPriority;
}

export interface TransportSession {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly state: SessionState;
  openChannel(config: ChannelConfig): Result<number, MuxError>;
  send(channelId: number, payload: Uint8Array, ctx?: ExecutionContext): Promise<Result<void, MuxError>>;
  onMessage(channelId: number, handler: (payload: Uint8Array, meta: FrameMeta) => void): () => void;
  close(reasonCode?: number): Promise<void>;
}

export interface SessionDriverOptions extends SchedulerOptions {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly clock?: ClockProvider;
  readonly maxReassemblyBufferBytes?: number;
  readonly reassemblyTtlMs?: number;
  readonly onPong?: (rttMs: number, nonce: number) => void;
  readonly onGoAway?: (lastProcessedMsgId: number, reasonCode: number) => void;
  readonly onChannelClose?: (channelId: number, reasonCode: number) => void;
}

export class MultiplexedSessionDriver implements TransportSession {
  public readonly sessionId: string;
  public readonly tenantId: string;
  private currentState: SessionState = "OPEN";
  private readonly scheduler: MultiplexedChannelScheduler;
  private readonly reassembler: FrameReassembler;
  private readonly clock: ClockProvider;
  private readonly handlers = new Map<number, Set<(payload: Uint8Array, meta: FrameMeta) => void>>();
  private readonly onPongCallback: ((rttMs: number, nonce: number) => void) | undefined;
  private readonly onGoAwayCallback: ((lastProcessedMsgId: number, reasonCode: number) => void) | undefined;
  private readonly onChannelCloseCallback: ((channelId: number, reasonCode: number) => void) | undefined;
  private lastProcessedMsgId = 0;
  private readonly pendingCreditGrants = new Map<number, number>();

  public constructor(
    private readonly port: RawDatagramPort,
    options: SessionDriverOptions
  ) {
    this.sessionId = options.sessionId;
    this.tenantId = options.tenantId;
    this.clock = options.clock ?? new SystemClock();
    this.onPongCallback = options.onPong;
    this.onGoAwayCallback = options.onGoAway;
    this.onChannelCloseCallback = options.onChannelClose;
    this.scheduler = new MultiplexedChannelScheduler(options);
    this.reassembler = new FrameReassembler({
      ...(options.maxReassemblyBufferBytes ? { maxReassemblyBufferBytes: options.maxReassemblyBufferBytes } : {}),
      ...(options.reassemblyTtlMs ? { reassemblyTtlMs: options.reassemblyTtlMs } : {}),
      clock: this.clock
    });

    // Reserve Channel 0 exclusively for CONTROL protocol
    this.scheduler.registerChannel({ channelId: 0, priority: 0, initialSendCredits: 1_048_576 });
  }

  public get state(): SessionState {
    return this.currentState;
  }

  public openChannel(config: ChannelConfig): Result<number, MuxError> {
    if (this.currentState !== "OPEN") {
      return err({ code: "CONTEXT_ABORTED", message: `Cannot open channel in state ${this.currentState}` });
    }
    if (!Number.isInteger(config.channelId) || config.channelId < 1 || config.channelId > 65_535) {
      return err({
        code: "INVALID_CHANNEL_ID",
        message: `channelId must be an integer between 1 and 65535 (got ${config.channelId})`
      });
    }
    this.scheduler.registerChannel(config);
    return ok(config.channelId);
  }

  public sendPing(nonce: number): Result<void, MuxError> {
    const payload = encodeControlMessage({
      opcode: CONTROL_OPCODE_PING,
      timestampMs: BigInt(this.clock.nowMs()),
      nonce
    });
    const enq = this.scheduler.enqueue(0, payload, undefined, MUX_FLAG_CONTROL);
    if (!enq.ok) return enq;
    this.pump();
    return ok(undefined);
  }

  public async send(
    channelId: number,
    payload: Uint8Array,
    ctx?: ExecutionContext
  ): Promise<Result<void, MuxError>> {
    if (ctx) {
      const check = assertActiveContext(ctx);
      if (!check.ok) return err({ code: "CONTEXT_ABORTED", message: check.error.message });
    }
    if (this.currentState !== "OPEN") {
      return err({ code: "CONTEXT_ABORTED", message: `Session state is ${this.currentState}` });
    }
    const enq = this.scheduler.enqueue(channelId, payload, ctx);
    if (!enq.ok) return enq;
    this.pump();
    return ok(undefined);
  }

  public onMessage(
    channelId: number,
    handler: (payload: Uint8Array, meta: FrameMeta) => void
  ): () => void {
    let set = this.handlers.get(channelId);
    if (!set) {
      set = new Set();
      this.handlers.set(channelId, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  private flushPendingCreditGrants(): void {
    if (this.currentState !== "OPEN" || this.pendingCreditGrants.size === 0) return;
    for (const [channelId, grantedBytes] of this.pendingCreditGrants.entries()) {
      if (grantedBytes <= 0) continue;
      const grant = encodeControlMessage({
        opcode: CONTROL_OPCODE_CREDIT_GRANT,
        targetChannelId: channelId,
        grantedBytes
      });
      const enq = this.scheduler.enqueue(0, grant, undefined, MUX_FLAG_CONTROL);
      if (enq.ok) {
        this.pendingCreditGrants.delete(channelId);
      }
    }
  }

  public pump(): number {
    this.flushPendingCreditGrants();
    let sent = 0;
    while (this.currentState !== "CLOSED" && this.port.canSend()) {
      const next = this.scheduler.nextFrame();
      if (!next.ok || next.value === null) break;
      const okToContinue = this.port.sendFrame(next.value);
      sent += 1;
      if (!okToContinue) break;
    }
    return sent;
  }

  public ingestFrame(frameBytes: Uint8Array): Result<ReassembledMessage | null, MuxError> {
    const res = this.reassembler.ingest(frameBytes);
    if (!res.ok || res.value === null) return res;

    const msg = res.value;
    this.lastProcessedMsgId = msg.messageId;

    if (msg.channelId === 0) {
      this.handleControlMessage(msg.payload);
      return ok(msg);
    }

    const listeners = this.handlers.get(msg.channelId);
    if (listeners) {
      const meta: FrameMeta = {
        channelId: msg.channelId,
        messageId: msg.messageId,
        priority: msg.priority
      };
      for (const fn of listeners) {
        fn(msg.payload, meta);
      }
    }

    // Coalesce consumed bytes into pending CREDIT_GRANT per channel and flush via pump()
    if (msg.payload.byteLength > 0 && this.currentState === "OPEN") {
      const prev = this.pendingCreditGrants.get(msg.channelId) ?? 0;
      this.pendingCreditGrants.set(msg.channelId, prev + msg.payload.byteLength);
      this.pump();
    }

    return ok(msg);
  }

  private handleControlMessage(payload: Uint8Array): void {
    const dec = decodeControlMessage(payload);
    if (!dec.ok) return;
    const ctrl = dec.value;

    switch (ctrl.opcode) {
      case CONTROL_OPCODE_PING: {
        const pong = encodeControlMessage({
          opcode: CONTROL_OPCODE_PONG,
          timestampMs: ctrl.timestampMs,
          nonce: ctrl.nonce
        });
        this.scheduler.enqueue(0, pong, undefined, MUX_FLAG_CONTROL);
        this.pump();
        break;
      }
      case CONTROL_OPCODE_PONG: {
        const rtt = Math.max(0, this.clock.nowMs() - Number(ctrl.timestampMs));
        this.onPongCallback?.(rtt, ctrl.nonce);
        break;
      }
      case CONTROL_OPCODE_CREDIT_GRANT: {
        this.scheduler.grantCredits(ctrl.targetChannelId, ctrl.grantedBytes);
        this.pump();
        break;
      }
      case CONTROL_OPCODE_CHANNEL_OPEN: {
        if (ctrl.channelId >= 1 && ctrl.channelId <= 65_535) {
          this.scheduler.registerChannel({
            channelId: ctrl.channelId,
            priority: ctrl.priority,
            initialSendCredits: ctrl.initialWindow
          });
        }
        break;
      }
      case CONTROL_OPCODE_CHANNEL_CLOSE: {
        if (ctrl.channelId >= 1) {
          this.scheduler.closeChannel(ctrl.channelId);
          this.handlers.delete(ctrl.channelId);
          this.onChannelCloseCallback?.(ctrl.channelId, ctrl.reasonCode);
        }
        break;
      }
      case CONTROL_OPCODE_GOAWAY: {
        this.currentState = "DRAINING";
        this.onGoAwayCallback?.(ctrl.lastProcessedMsgId, ctrl.reasonCode);
        break;
      }
      default:
        break;
    }
  }

  public async close(reasonCode = 0): Promise<void> {
    if (this.currentState === "CLOSED") return;
    this.currentState = "DRAINING";
    const goaway = encodeControlMessage({
      opcode: CONTROL_OPCODE_GOAWAY,
      lastProcessedMsgId: this.lastProcessedMsgId,
      reasonCode
    });
    this.scheduler.enqueue(0, goaway, undefined, MUX_FLAG_CONTROL);
    this.pump();
    this.currentState = "CLOSED";
    this.port.close(reasonCode);
  }
}
