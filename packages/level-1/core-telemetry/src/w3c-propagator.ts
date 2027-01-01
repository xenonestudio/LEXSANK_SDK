// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, formatHlcStamp, SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { SpanContext, SpanEvent, SpanKind, SpanRecord, SpanStatus } from "./contracts.js";

export const W3C_BINARY_BYTES = 26;
export const ZERO_TRACE_ID = "00000000000000000000000000000000";
export const ZERO_SPAN_ID = "0000000000000000";

const HEX32_RE = /^[0-9a-f]{32}$/;
const HEX16_RE = /^[0-9a-f]{16}$/;
const HEX2_RE = /^[0-9a-f]{2}$/;
const TRACESTATE_KEY_RE = /^[a-z0-9_*/@-]{1,256}$/;

export type TracePropagationErrorCode =
  | "W3C_INVALID_FORMAT"
  | "W3C_INVALID_VERSION"
  | "W3C_ZERO_IDENTIFIER"
  | "W3C_INVALID_BINARY_LENGTH";

export interface TracePropagationError {
  readonly code: TracePropagationErrorCode;
  readonly message: string;
}

export interface TracedExecutionContext extends ExecutionContext {
  readonly traceContext?: SpanContext;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function generateRandomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  let allZero = true;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) buf[buf.length - 1] = 1;
  return bytesToHex(buf);
}

export function sanitizeTraceState(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const entries = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const valid: string[] = [];
  let totalBytes = 0;

  for (const entry of entries) {
    if (valid.length >= 32) break;
    const eqIdx = entry.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = entry.slice(0, eqIdx).trim();
    const v = entry.slice(eqIdx + 1).trim();
    if (!TRACESTATE_KEY_RE.test(k) || v.length === 0 || /[\r\n,]/.test(v)) continue;
    const pair = `${k}=${v}`;
    const addedBytes = pair.length + (valid.length > 0 ? 1 : 0);
    if (totalBytes + addedBytes > 512) break;
    valid.push(pair);
    totalBytes += addedBytes;
  }

  return valid.length > 0 ? valid.join(",") : undefined;
}

export class W3CTraceContextPropagator {
  public injectText(spanContext: SpanContext, carrier: Record<string, string>): void {
    const flagsHex = (spanContext.traceFlags & 0xff).toString(16).padStart(2, "0");
    carrier["traceparent"] = `00-${spanContext.traceId.toLowerCase()}-${spanContext.spanId.toLowerCase()}-${flagsHex}`;
    const safeState = sanitizeTraceState(spanContext.traceState);
    if (safeState) {
      carrier["tracestate"] = safeState;
    }
  }

  public extractText(carrier: Readonly<Record<string, string | undefined>>): Result<SpanContext, TracePropagationError> {
    let traceparent: string | undefined;
    let tracestate: string | undefined;

    for (const [k, v] of Object.entries(carrier)) {
      const lower = k.toLowerCase();
      if (lower === "traceparent") traceparent = v?.trim();
      else if (lower === "tracestate") tracestate = v;
    }

    if (!traceparent) {
      return err({ code: "W3C_INVALID_FORMAT", message: "Missing traceparent header" });
    }

    const parts = traceparent.toLowerCase().split("-");
    if (parts.length < 4) {
      return err({ code: "W3C_INVALID_FORMAT", message: "Invalid traceparent field count" });
    }

    const version = parts[0] ?? "";
    const traceId = parts[1] ?? "";
    const spanId = parts[2] ?? "";
    const flagsHex = parts[3] ?? "";

    if (!HEX2_RE.test(version) || version === "ff") {
      return err({ code: "W3C_INVALID_VERSION", message: `Invalid W3C version: ${version}` });
    }
    if (version === "00" && (parts.length !== 4 || traceparent.length !== 55)) {
      return err({ code: "W3C_INVALID_FORMAT", message: "Version 00 traceparent must be exactly 55 characters" });
    }
    if (!HEX32_RE.test(traceId) || !HEX16_RE.test(spanId) || !HEX2_RE.test(flagsHex)) {
      return err({ code: "W3C_INVALID_FORMAT", message: "Malformed hex in traceparent" });
    }
    if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) {
      return err({ code: "W3C_ZERO_IDENTIFIER", message: "traceId and spanId must not be all zeros" });
    }

    const cleanState = sanitizeTraceState(tracestate);
    return ok({
      traceId,
      spanId,
      traceFlags: Number.parseInt(flagsHex, 16),
      ...(cleanState ? { traceState: cleanState } : {}),
      isRemote: true
    });
  }

  public encodeBinary(spanContext: SpanContext): Result<Uint8Array, TracePropagationError> {
    const traceId = spanContext.traceId.toLowerCase();
    const spanId = spanContext.spanId.toLowerCase();
    if (!HEX32_RE.test(traceId) || !HEX16_RE.test(spanId)) {
      return err({ code: "W3C_INVALID_FORMAT", message: "Invalid traceId or spanId hex" });
    }
    if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) {
      return err({ code: "W3C_ZERO_IDENTIFIER", message: "traceId and spanId must not be all zeros" });
    }

    const out = new Uint8Array(W3C_BINARY_BYTES);
    out[0] = 0x00;
    out.set(hexToBytes(traceId), 1);
    out.set(hexToBytes(spanId), 17);
    out[25] = spanContext.traceFlags & 0xff;
    return ok(out);
  }

  public decodeBinary(bytes: Uint8Array): Result<SpanContext, TracePropagationError> {
    if (bytes.byteLength !== W3C_BINARY_BYTES) {
      return err({
        code: "W3C_INVALID_BINARY_LENGTH",
        message: `Expected ${W3C_BINARY_BYTES} bytes, got ${bytes.byteLength}`
      });
    }
    const version = bytes[0] ?? 0xff;
    if (version === 0xff) {
      return err({ code: "W3C_INVALID_VERSION", message: "Reserved W3C binary version 0xff" });
    }
    const traceId = bytesToHex(bytes.subarray(1, 17));
    const spanId = bytesToHex(bytes.subarray(17, 25));
    if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) {
      return err({ code: "W3C_ZERO_IDENTIFIER", message: "Binary traceId or spanId is all zeros" });
    }
    return ok({
      traceId,
      spanId,
      traceFlags: bytes[25] ?? 0,
      isRemote: true
    });
  }

  public injectFromExecutionContext(
    context: TracedExecutionContext,
    carrier: Record<string, string>
  ): boolean {
    if (!context.traceContext) return false;
    this.injectText(context.traceContext, carrier);
    return true;
  }

  public extractToExecutionContext(
    carrier: Readonly<Record<string, string | undefined>>,
    baseContext: ExecutionContext
  ): Result<TracedExecutionContext, TracePropagationError> {
    const ext = this.extractText(carrier);
    if (!ext.ok) return ext;
    return ok({ ...baseContext, traceContext: ext.value });
  }
}

export interface ScopedSpanHandle {
  readonly traceId: string;
  readonly spanId: string;
  setAttribute(key: string, value: unknown): void;
  addEvent(name: string, attributes?: Record<string, unknown>): void;
  setStatus(status: SpanStatus): void;
}

export interface WithSpanOptions {
  readonly kind?: SpanKind;
  readonly clock?: ClockProvider;
  readonly hlc?: BoundedHlcClock;
  readonly maxAttributes?: number;
  readonly maxEvents?: number;
  readonly onSpanFinished?: (span: SpanRecord) => void;
}

export async function withSpan<T>(
  name: string,
  options: WithSpanOptions,
  context: TracedExecutionContext,
  fn: (childContext: TracedExecutionContext, span: ScopedSpanHandle) => Promise<T> | T
): Promise<T> {
  const clock = options.clock ?? new SystemClock();
  const hlc = options.hlc;
  const maxAttributes = Math.max(1, options.maxAttributes ?? 64);
  const maxEvents = Math.max(1, options.maxEvents ?? 128);
  const parent = context.traceContext;
  const traceId = parent?.traceId ?? generateRandomHex(16);
  const spanId = generateRandomHex(8);
  const traceFlags = parent?.traceFlags ?? 1;

  const startTimeMs = clock.nowMs();
  const startHlc = hlc ? formatHlcStamp(hlc.now()) : undefined;
  const attrs: Record<string, unknown> = {};
  let attrCount = 0;
  const events: SpanEvent[] = [];
  let status: SpanStatus = { code: "OK" };

  const handle: ScopedSpanHandle = {
    traceId,
    spanId,
    setAttribute(key: string, value: unknown): void {
      if (key === "__proto__" || key === "constructor" || key === "prototype") return;
      if (!(key in attrs)) {
        if (attrCount >= maxAttributes) return;
        attrCount += 1;
      }
      attrs[key] = value;
    },
    addEvent(eventName: string, eventAttrs: Record<string, unknown> = {}): void {
      if (events.length >= maxEvents) return;
      const hlcStr = hlc ? formatHlcStamp(hlc.now()) : undefined;
      events.push({
        name: eventName,
        timestampMs: clock.nowMs(),
        ...(hlcStr ? { hlcTimestamp: hlcStr } : {}),
        attributes: redactObject(eventAttrs)
      });
    },
    setStatus(next: SpanStatus): void {
      status = next;
    }
  };

  const childContext: TracedExecutionContext = {
    ...context,
    traceContext: {
      traceId,
      spanId,
      traceFlags,
      ...(parent?.traceState ? { traceState: parent.traceState } : {})
    }
  };

  try {
    const out = await fn(childContext, handle);
    if (
      typeof out === "object" &&
      out !== null &&
      "ok" in out &&
      (out as { ok: unknown }).ok === false &&
      "error" in out
    ) {
      const errObj = (out as { error: { code?: string; message?: string } }).error;
      status = { code: "ERROR", message: errObj?.message ?? "Result error" };
      if (errObj?.code) attrs["error.code"] = errObj.code;
    }
    return out;
  } catch (caught) {
    status = {
      code: "ERROR",
      message: caught instanceof Error ? caught.message : String(caught)
    };
    throw caught;
  } finally {
    const endTimeMs = Math.max(startTimeMs, clock.nowMs());
    const endHlc = hlc ? formatHlcStamp(hlc.now()) : undefined;
    const record: SpanRecord = {
      traceId,
      spanId,
      ...(parent?.spanId ? { parentSpanId: parent.spanId } : {}),
      traceFlags,
      tenantId: context.tenantId,
      correlationId: context.correlationId,
      name,
      kind: options.kind ?? "INTERNAL",
      startTimeMs,
      endTimeMs,
      ...(startHlc ? { startHlc } : {}),
      ...(endHlc ? { endHlc } : {}),
      status,
      attributes: redactObject(attrs),
      events
    };
    options.onSpanFinished?.(record);
  }
}
