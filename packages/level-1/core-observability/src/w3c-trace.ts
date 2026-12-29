// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import type {
  ContextPropagatorPort,
  ObservabilityError,
  TraceIdGeneratorPort,
  W3CTraceContext
} from "./types.js";

const TRACEPARENT_REGEX = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = "00000000000000000000000000000000";
const ZERO_PARENT_ID = "0000000000000000";
const MAX_TRACESTATE_ENTRIES = 32;
const MAX_TRACESTATE_LENGTH = 512;
const TRACESTATE_KEY_REGEX = /^(?:[a-z][a-z0-9_\-*/]{0,255}|[a-z0-9][a-z0-9_\-*/]{0,240}@[a-z][a-z0-9_\-*/]{0,13})$/;

export function parseTraceparent(header: string): Result<W3CTraceContext, ObservabilityError> {
  const trimmed = header.trim();
  const match = TRACEPARENT_REGEX.exec(trimmed);
  if (!match) {
    return err({ code: "INVALID_TRACEPARENT", message: "Invalid W3C traceparent format" });
  }
  const version = match[1];
  const traceId = match[2];
  const parentId = match[3];
  const flagsHex = match[4];

  if (version !== "00" || !traceId || !parentId || !flagsHex) {
    return err({ code: "INVALID_TRACEPARENT", message: `Unsupported traceparent version: ${version}` });
  }
  if (traceId === ZERO_TRACE_ID) {
    return err({ code: "INVALID_TRACEPARENT", message: "traceId cannot be all zeros" });
  }
  if (parentId === ZERO_PARENT_ID) {
    return err({ code: "INVALID_TRACEPARENT", message: "parentId cannot be all zeros" });
  }

  return ok({
    version: "00",
    traceId,
    parentId,
    traceFlags: Number.parseInt(flagsHex, 16)
  });
}

export function formatTraceparent(ctx: W3CTraceContext): string {
  const flags = (ctx.traceFlags & 0xff).toString(16).padStart(2, "0");
  return `${ctx.version}-${ctx.traceId}-${ctx.parentId}-${flags}`;
}

export function parseTracestate(header: string): Result<ReadonlyMap<string, string>, ObservabilityError> {
  const map = new Map<string, string>();
  const trimmed = header.trim();
  if (!trimmed) return ok(map);
  if (trimmed.length > MAX_TRACESTATE_LENGTH) {
    return err({ code: "INVALID_TRACESTATE", message: "tracestate exceeds maximum W3C length (512)" });
  }

  const members = trimmed.split(",");
  if (members.length > MAX_TRACESTATE_ENTRIES) {
    return err({ code: "INVALID_TRACESTATE", message: "tracestate exceeds maximum W3C entries (32)" });
  }

  for (const raw of members) {
    const member = raw.trim();
    if (!member) continue;
    const eqIdx = member.indexOf("=");
    if (eqIdx <= 0) {
      return err({ code: "INVALID_TRACESTATE", message: "Invalid tracestate member syntax" });
    }
    const key = member.slice(0, eqIdx).trim();
    const val = member.slice(eqIdx + 1).trim();
    if (!TRACESTATE_KEY_REGEX.test(key) || !val || val.includes(",") || val.includes("=")) {
      return err({ code: "INVALID_TRACESTATE", message: `Invalid tracestate key or value: ${key}` });
    }
    map.set(key, val);
  }
  return ok(map);
}

export function formatTracestate(state: ReadonlyMap<string, string>): string {
  const parts: string[] = [];
  for (const [k, v] of state.entries()) {
    parts.push(`${k}=${v}`);
    if (parts.length >= MAX_TRACESTATE_ENTRIES) break;
  }
  return parts.join(",");
}

export class W3CContextPropagator implements ContextPropagatorPort {
  public extract(
    headers: Readonly<Record<string, string | undefined>>
  ): Result<W3CTraceContext, ObservabilityError> {
    const tp = headers["traceparent"] ?? headers["Traceparent"];
    if (!tp) {
      return err({ code: "INVALID_TRACEPARENT", message: "Missing traceparent header" });
    }
    const parsed = parseTraceparent(tp);
    if (!parsed.ok) return parsed;

    const ts = headers["tracestate"] ?? headers["Tracestate"];
    if (ts) {
      const stateRes = parseTracestate(ts);
      if (!stateRes.ok) return stateRes;
      return ok({ ...parsed.value, traceState: stateRes.value });
    }
    return parsed;
  }

  public inject(ctx: W3CTraceContext, headers: Record<string, string>): void {
    headers["traceparent"] = formatTraceparent(ctx);
    if (ctx.traceState && ctx.traceState.size > 0) {
      headers["tracestate"] = formatTracestate(ctx.traceState);
    }
  }
}

export function createDeterministicIdGenerator(seed = 1): TraceIdGeneratorPort {
  let traceCounter = Math.max(1, seed);
  let spanCounter = Math.max(1, seed);
  return {
    nextTraceId(): string {
      const v = traceCounter++;
      return v.toString(16).padStart(32, "0");
    },
    nextSpanId(): string {
      const v = spanCounter++;
      return v.toString(16).padStart(16, "0");
    }
  };
}
