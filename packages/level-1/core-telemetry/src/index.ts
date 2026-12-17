// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import {
  defaultIdGenerator,
  MonotonicTelemetryClock,
  type IdGenerator
} from "@lexsank/core-time";

export interface TelemetrySpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export class SpanFilterEngine {
  private readonly patterns: readonly string[];

  public constructor(patterns: readonly string[]) {
    this.patterns = patterns;
  }

  public shouldCapture(spanName: string): boolean {
    if (this.patterns.length === 0) return true;
    return this.patterns.some((p) => matchesPattern(p, spanName, ":"));
  }
}

export interface ActiveSpanHandle {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startTimeMs: number;
  readonly context: ExecutionContext;
}

const BLOCKED_SPAN_PATTERNS: readonly string[] = ["debug:**", "**:pprof", "**:pprof:**"];

export class SpanRecorder {
  private readonly clock: MonotonicTelemetryClock;
  private readonly idGenerator: IdGenerator;
  private readonly filter: SpanFilterEngine;
  private readonly maxAttributes: number;

  public constructor(options?: {
    clock?: MonotonicTelemetryClock;
    idGenerator?: IdGenerator;
    filterPatterns?: readonly string[];
    maxAttributes?: number;
  }) {
    this.clock = options?.clock ?? new MonotonicTelemetryClock();
    this.idGenerator = options?.idGenerator ?? defaultIdGenerator;
    this.filter = new SpanFilterEngine(options?.filterPatterns ?? []);
    this.maxAttributes = Math.max(1, options?.maxAttributes ?? 64);
  }

  public startSpan(
    name: string,
    context: ExecutionContext,
    parentSpanId?: string,
    traceId?: string
  ): Result<ActiveSpanHandle, KernelError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const normalizedSpanName = name.trim().toLowerCase().replace(/[/.]+/g, ":");
    if (BLOCKED_SPAN_PATTERNS.some((p) => matchesPattern(p, normalizedSpanName, ":"))) {
      return err(
        new KernelError({
          code: "SPAN_BLOCKED",
          message: `Blocked internal debug/profiling span: ${name}`,
          statusCode: 403
        })
      );
    }

    return ok({
      traceId: traceId ?? this.idGenerator.nextId("trc"),
      spanId: this.idGenerator.nextId("spn"),
      ...(parentSpanId !== undefined ? { parentSpanId } : {}),
      name,
      startTimeMs: this.clock.nowMs(),
      context
    });
  }

  public finishSpan(
    handle: ActiveSpanHandle,
    attributes: Record<string, unknown> = {}
  ): Result<TelemetrySpan | null, KernelError> {
    const ctx = assertActiveContext(handle.context);
    if (!ctx.ok) return err(ctx.error);

    if (!this.filter.shouldCapture(handle.name)) {
      return ok(null);
    }

    const boundedAttrs: Record<string, unknown> = {};
    const entries = Object.entries(attributes);
    for (let i = 0; i < Math.min(entries.length, this.maxAttributes); i++) {
      const entry = entries[i];
      if (entry) boundedAttrs[entry[0]] = entry[1];
    }

    const endTimeMs = Math.max(handle.startTimeMs, this.clock.nowMs());
    return ok({
      traceId: handle.traceId,
      spanId: handle.spanId,
      ...(handle.parentSpanId !== undefined ? { parentSpanId: handle.parentSpanId } : {}),
      name: handle.name,
      startTimeMs: handle.startTimeMs,
      endTimeMs,
      tenantId: handle.context.tenantId,
      correlationId: handle.context.correlationId,
      attributes: redactObject(boundedAttrs)
    });
  }
}

export * from "./contracts.js";
export * from "./w3c-propagator.js";
export * from "./ring-buffer.js";
export * from "./hdr-histogram.js";
export * from "./metrics-collector.js";
export * from "./otlp-exporter.js";
