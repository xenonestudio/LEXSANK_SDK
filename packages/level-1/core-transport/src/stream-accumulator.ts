// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { MUX_FRAME_MAGIC, MUX_HEADER_BYTES, type MuxError } from "./mux-frame.js";

export class StreamFrameAccumulator {
  private readonly maxFrameBytes: number;
  private readonly maxBufferBytes: number;
  private buffer: Uint8Array;
  private head = 0;
  private tail = 0;

  public constructor(maxFrameBytes = 1_048_576) {
    this.maxFrameBytes = Math.max(MUX_HEADER_BYTES + 1, maxFrameBytes);
    this.maxBufferBytes = this.maxFrameBytes * 2;
    this.buffer = new Uint8Array(Math.min(4096, this.maxBufferBytes));
  }

  public get bufferedBytes(): number {
    return this.tail - this.head;
  }

  public reset(): void {
    this.head = 0;
    this.tail = 0;
  }

  private ensureCapacity(additionalBytes: number): boolean {
    const active = this.tail - this.head;
    const needed = active + additionalBytes;
    if (needed > this.maxBufferBytes) return false;

    if (this.buffer.byteLength - this.tail >= additionalBytes) {
      return true;
    }

    // Compact in-place if total capacity suffices
    if (this.buffer.byteLength >= needed) {
      if (active > 0 && this.head > 0) {
        this.buffer.copyWithin(0, this.head, this.tail);
      }
      this.head = 0;
      this.tail = active;
      return true;
    }

    // Grow exponentially (O(1) amortized, anti-Slowloris)
    let nextCap = Math.max(256, this.buffer.byteLength);
    while (nextCap < needed) nextCap *= 2;
    nextCap = Math.min(nextCap, this.maxBufferBytes);

    const nextBuf = new Uint8Array(nextCap);
    if (active > 0) {
      nextBuf.set(this.buffer.subarray(this.head, this.tail), 0);
    }
    this.buffer = nextBuf;
    this.head = 0;
    this.tail = active;
    return true;
  }

  public push(chunk: Uint8Array): Result<readonly Uint8Array[], MuxError> {
    if (chunk.byteLength === 0) return ok([]);

    if (!this.ensureCapacity(chunk.byteLength)) {
      this.reset();
      return err({
        code: "FRAME_TOO_LARGE",
        message: `Stream buffer overflow: incoming chunk exceeds maxBufferBytes (${this.maxBufferBytes})`
      });
    }

    this.buffer.set(chunk, this.tail);
    this.tail += chunk.byteLength;

    const frames: Uint8Array[] = [];

    while (this.tail - this.head >= MUX_HEADER_BYTES) {
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset + this.head, MUX_HEADER_BYTES);
      const magic = view.getUint16(0, false);
      if (magic !== MUX_FRAME_MAGIC) {
        this.reset();
        return err({
          code: "INVALID_MAGIC",
          message: `Stream protocol violation: invalid magic 0x${magic.toString(16)}`
        });
      }

      const payloadLen = view.getUint16(10, false);
      const totalFrameLen = MUX_HEADER_BYTES + payloadLen;
      if (totalFrameLen > this.maxFrameBytes) {
        this.reset();
        return err({
          code: "FRAME_TOO_LARGE",
          message: `Stream protocol violation: frame ${totalFrameLen} exceeds max ${this.maxFrameBytes}`
        });
      }

      if (this.tail - this.head < totalFrameLen) {
        break;
      }

      frames.push(this.buffer.slice(this.head, this.head + totalFrameLen));
      this.head += totalFrameLen;
    }

    if (this.head === this.tail) {
      this.head = 0;
      this.tail = 0;
    }

    return ok(frames);
  }
}
