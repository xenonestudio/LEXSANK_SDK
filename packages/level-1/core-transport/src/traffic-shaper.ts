// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { TransportError } from "./index.js";

export type TrafficShapingProfile = "standard" | "padded" | "constant-rate";

export interface TrafficShaperOptions {
  readonly profile?: TrafficShapingProfile;
  readonly fixedFrameBytes?: number; // Default 256 (max payload = fixedFrameBytes - 2)
  readonly slotIntervalMs?: number; // Used only in "constant-rate" pacing
  readonly clock?: ClockProvider;
}

const CHAFF_MARKER = 0xffff;
const HEADER_LEN = 2;

export class TrafficShaper {
  public readonly profile: TrafficShapingProfile;
  public readonly fixedFrameBytes: number;
  public readonly slotIntervalMs: number;
  private readonly clock: ClockProvider;
  private nextSlotMs: number;

  public constructor(options: TrafficShaperOptions = {}) {
    this.profile = options.profile ?? "standard";
    this.fixedFrameBytes = Math.max(64, Math.min(65530, options.fixedFrameBytes ?? 256));
    this.slotIntervalMs = Math.max(5, options.slotIntervalMs ?? 50);
    this.clock = options.clock ?? new SystemClock();
    this.nextSlotMs = this.clock.nowMs();
  }

  /** Zero-overhead pass-through in "standard" mode; fixed-size padded frame otherwise. */
  public shapePayload(
    payload: Uint8Array,
    rng?: (buf: Uint8Array) => Uint8Array
  ): Result<Uint8Array, TransportError> {
    if (this.profile === "standard") {
      return ok(payload);
    }

    const maxPayload = this.fixedFrameBytes - HEADER_LEN;
    if (payload.byteLength > maxPayload || payload.byteLength >= CHAFF_MARKER) {
      return err({
        code: "FRAME_TOO_LARGE",
        message: `Payload (${payload.byteLength}B) exceeds fixed frame capacity (${maxPayload}B)`
      });
    }

    const out = new Uint8Array(this.fixedFrameBytes);
    const padLen = this.fixedFrameBytes - HEADER_LEN - payload.byteLength;
    if (padLen > 0) {
      const padSlice = out.subarray(HEADER_LEN + payload.byteLength);
      if (rng) {
        rng(padSlice);
      } else if (typeof globalThis.crypto?.getRandomValues === "function") {
        globalThis.crypto.getRandomValues(padSlice);
      }
    }

    out[0] = (payload.byteLength >>> 8) & 0xff;
    out[1] = payload.byteLength & 0xff;
    out.set(payload, HEADER_LEN);
    return ok(out);
  }

  public unshapePayload(frame: Uint8Array): Result<Uint8Array | null, TransportError> {
    if (this.profile === "standard") {
      return ok(frame);
    }
    if (frame.byteLength < HEADER_LEN) {
      return err({ code: "DECODE_FAILED", message: "Shaped frame shorter than 2-byte header" });
    }
    const declaredLen = ((frame[0] ?? 0) << 8) | (frame[1] ?? 0);
    if (declaredLen === CHAFF_MARKER) {
      return ok(null); // Chaff/dummy frame — silently discard
    }
    if (HEADER_LEN + declaredLen > frame.byteLength) {
      return err({ code: "DECODE_FAILED", message: "Shaped frame length exceeds buffer bounds" });
    }
    return ok(frame.subarray(HEADER_LEN, HEADER_LEN + declaredLen));
  }

  public createChaffFrame(rng?: (buf: Uint8Array) => Uint8Array): Uint8Array {
    const out = new Uint8Array(this.fixedFrameBytes);
    const padSlice = out.subarray(HEADER_LEN);
    if (rng) {
      rng(padSlice);
    } else if (typeof globalThis.crypto?.getRandomValues === "function") {
      globalThis.crypto.getRandomValues(padSlice);
    }
    out[0] = 0xff;
    out[1] = 0xff;
    return out;
  }

  /** Pull-based constant-rate slot checker (no background timer leaks). */
  public shouldEmitSlot(): boolean {
    if (this.profile !== "constant-rate") return false;
    const now = this.clock.nowMs();
    if (now >= this.nextSlotMs) {
      this.nextSlotMs = now + this.slotIntervalMs;
      return true;
    }
    return false;
  }
}
