// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";

export const MUX_FRAME_MAGIC = 0x4c53; // "LS"
export const MUX_FRAME_VERSION = 0x01;
export const MUX_HEADER_BYTES = 18;
export const MUX_MAX_PAYLOAD_BYTES = 65_535;

export const MUX_FLAG_FIN = 0x01;
export const MUX_FLAG_CONTROL = 0x02;
export const MUX_FLAG_COMPRESSED = 0x04;

export type MuxPriority = 0 | 1 | 2 | 3; // 0=CONTROL, 1=HIGH, 2=NORMAL, 3=BULK

export type MuxErrorCode =
  | "INVALID_MAGIC"
  | "UNSUPPORTED_VERSION"
  | "DECODE_FAILED"
  | "FRAME_TOO_LARGE"
  | "OUT_OF_ORDER_FRAGMENT"
  | "REASSEMBLY_BUFFER_EXCEEDED"
  | "UNKNOWN_CHANNEL"
  | "INVALID_CHANNEL_ID"
  | "QUEUE_OVERFLOW"
  | "CONTEXT_ABORTED";

export interface MuxError {
  readonly code: MuxErrorCode;
  readonly message: string;
}

export interface MuxFrameHeader {
  readonly version: number;
  readonly flags: number;
  readonly channelId: number;
  readonly messageId: number;
  readonly fragmentIndex: number;
  readonly payloadLength: number;
  readonly priority: MuxPriority;
}

export interface MuxFrame {
  readonly header: MuxFrameHeader;
  readonly payload: Uint8Array;
}

export function encodeMuxFrame(frame: MuxFrame): Result<Uint8Array, MuxError> {
  const payloadLen = frame.payload.byteLength;
  if (payloadLen > MUX_MAX_PAYLOAD_BYTES) {
    return err({
      code: "FRAME_TOO_LARGE",
      message: `Mux payload ${payloadLen} exceeds ${MUX_MAX_PAYLOAD_BYTES}`
    });
  }

  const out = new Uint8Array(MUX_HEADER_BYTES + payloadLen);
  const view = new DataView(out.buffer);
  view.setUint16(0, MUX_FRAME_MAGIC, false);
  view.setUint8(2, frame.header.version);
  view.setUint8(3, frame.header.flags & 0xff);
  view.setUint16(4, frame.header.channelId & 0xffff, false);
  view.setUint16(6, frame.header.messageId & 0xffff, false);
  view.setUint16(8, frame.header.fragmentIndex & 0xffff, false);
  view.setUint16(10, payloadLen, false);
  view.setUint8(12, frame.header.priority);
  // Bytes 13..17 reserved = 0x00
  out.set(frame.payload, MUX_HEADER_BYTES);
  return ok(out);
}

export function decodeMuxFrame(bytes: Uint8Array): Result<MuxFrame, MuxError> {
  if (bytes.byteLength < MUX_HEADER_BYTES) {
    return err({ code: "DECODE_FAILED", message: "Mux frame shorter than 18 bytes" });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(0, false);
  if (magic !== MUX_FRAME_MAGIC) {
    return err({ code: "INVALID_MAGIC", message: `Invalid mux magic 0x${magic.toString(16)}` });
  }
  const version = view.getUint8(2);
  if (version !== MUX_FRAME_VERSION) {
    return err({ code: "UNSUPPORTED_VERSION", message: `Unsupported mux version ${version}` });
  }
  const flags = view.getUint8(3);
  const channelId = view.getUint16(4, false);
  const messageId = view.getUint16(6, false);
  const fragmentIndex = view.getUint16(8, false);
  const payloadLength = view.getUint16(10, false);
  const rawPriority = view.getUint8(12);
  if (rawPriority > 3) {
    return err({ code: "DECODE_FAILED", message: `Invalid priority ${rawPriority}` });
  }
  if (bytes.byteLength !== MUX_HEADER_BYTES + payloadLength) {
    return err({
      code: "DECODE_FAILED",
      message: `Mux frame length mismatch: expected ${MUX_HEADER_BYTES + payloadLength}, got ${bytes.byteLength}`
    });
  }

  const payload = bytes.subarray(MUX_HEADER_BYTES, MUX_HEADER_BYTES + payloadLength);
  return ok({
    header: {
      version,
      flags,
      channelId,
      messageId,
      fragmentIndex,
      payloadLength,
      priority: rawPriority as MuxPriority
    },
    payload
  });
}

export interface CreditGrantControl {
  readonly targetChannelId: number;
  readonly grantedBytes: number;
}

export function encodeCreditGrantPayload(grant: CreditGrantControl): Uint8Array {
  const buf = new Uint8Array(6);
  const view = new DataView(buf.buffer);
  view.setUint16(0, grant.targetChannelId & 0xffff, false);
  view.setUint32(2, Math.max(0, grant.grantedBytes) >>> 0, false);
  return buf;
}

export function decodeCreditGrantPayload(bytes: Uint8Array): Result<CreditGrantControl, MuxError> {
  if (bytes.byteLength !== 6) {
    return err({ code: "DECODE_FAILED", message: "CREDIT_GRANT payload must be 6 bytes" });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return ok({
    targetChannelId: view.getUint16(0, false),
    grantedBytes: view.getUint32(2, false)
  });
}
