// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, SystemClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import type {
  ObservabilityError,
  SamplerPort,
  SpanExporterPort,
  SpanLifecycleState,
  SpanRecord,
  SpanStatusCode,
  TraceIdGeneratorPort,
  W3CTraceContext
} from "./types.js";
import { createDeterministicIdGenerator } from "./w3c-trace.js";

export interface CausalTracerOptions {
  readonly nodeId: string;
  readonly clock?: ClockProvider;
  readonly idGenerator?: TraceIdGeneratorPort;
  readonly sampler?: SamplerPort;
  readonly maxBufferSize?: number;
  readonly maxHlcDriftMs?: number;
}

export interface StartSpanOptions {
  readonly parent?: W3CTraceContext;
  readonly remoteHlc?: HlcStamp;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export class ActiveSpan {
  private readonly traceId: string;
  private readonly spanId: string;
  private readonly parentSpanId: string | undefined;
  private readonly tenantId: string;
  private readonly name: string;
  private readonly startHlc: HlcStamp;
  private readonly startWallMs: number;
  private readonly shouldRecord: boolean;
  private readonly clock: ClockProvider;
  private readonly hlcClock: BoundedHlcClock;
  private readonly onEnd: (record: SpanRecord) => void;
  private attributes: Record<string, unknown>;
  private state: SpanLifecycleState = "ACTIVE";
  private status: SpanStatusCode = "UNSET";

  public constructor(params: {
    traceId: string;
    spanId: string;
    parentSpanId: string | undefined;
    tenantId: string;
    name: string;
    startHlc: HlcStamp;
    startWallMs: number;
    shouldRecord: boolean;
    attributes: Readonly<Record<string, unknown>> | undefined;
    clock: ClockProvider;
    hlcClock: BoundedHlcClock;
    onEnd: (record: SpanRecord) => void;
  }) {
    this.traceId = params.traceId;
    this.spanId = params.spanId;
    this.parentSpanId = params.parentSpanId;
    this.tenantId = params.tenantId;
    this.name = params.name;
    this.startHlc = params.startHlc;
    this.startWallMs = params.startWallMs;
    this.shouldRecord = params.shouldRecord;
    this.attributes = params.attributes ? { ...params.attributes } : {};
    this.clock = params.clock;
    this.hlcClock = params.hlcClock;
    this.onEnd = params.onEnd;
  }

  public get context(): W3CTraceContext {
    return {
      version: "00",
      traceId: this.traceId,
      parentId: this.spanId,
      traceFlags: this.shouldRecord ? 0x01 : 0x00
    };
  }

  public get lifecycleState(): SpanLifecycleState {
    return this.state;
  }

  public setAttribute(key: string, value: unknown): Result<void, ObservabilityError> {
    if (this.state !== "ACTIVE") {
      return err({ code: "SPAN_ALREADY_ENDED", message: "Cannot modify attribute on ended span" });
    }
    this.attributes[key] = value;
    return ok(undefined);
  }

  public end(status: SpanStatusCode = "OK"): Result<SpanRecord, ObservabilityError> {
    return this.finalize("ENDED", status);
  }

  public cancel(): Result<SpanRecord, ObservabilityError> {
    return this.finalize("CANCELLED", "ERROR");
  }

  private finalize(
    nextState: "ENDED" | "CANCELLED",
    status: SpanStatusCode
  ): Result<SpanRecord, ObservabilityError> {
    if (this.state !== "ACTIVE") {
      return err({ code: "SPAN_ALREADY_ENDED", message: "Span has already been finalized" });
    }
    this.state = nextState;
    this.status = status;
    const endHlc = this.hlcClock.now();
    const endWallMs = this.clock.nowMs();
    const safeAttrs = redactObject(this.attributes);
    const record: SpanRecord = {
      traceId: this.traceId,
      spanId: this.spanId,
      ...(this.parentSpanId !== undefined ? { parentSpanId: this.parentSpanId } : {}),
      tenantId: this.tenantId,
      name: this.name,
      startHlc: this.startHlc,
      endHlc,
      startWallMs: this.startWallMs,
      endWallMs,
      status: this.status,
      state: this.state,
      attributes: safeAttrs
    };
    if (this.shouldRecord) {
      this.onEnd(record);
    }
    return ok(record);
  }
}

export class CausalTracer {
  private readonly clock: ClockProvider;
  private readonly hlcClock: BoundedHlcClock;
  private readonly idGenerator: TraceIdGeneratorPort;
  private readonly sampler: SamplerPort;
  private readonly maxBufferSize: number;
  private readonly buffer: SpanRecord[] = [];
  private droppedSpans = 0;

  public constructor(options: CausalTracerOptions) {
    this.clock = options.clock ?? new SystemClock();
    this.hlcClock = new BoundedHlcClock(
      options.nodeId,
      this.clock,
      options.maxHlcDriftMs !== undefined ? { maxDriftMs: options.maxHlcDriftMs } : undefined
    );
    this.idGenerator = options.idGenerator ?? createDeterministicIdGenerator(1);
    this.sampler = options.sampler ?? { shouldSample: () => "RECORD_AND_SAMPLE" };
    this.maxBufferSize = Math.max(1, options.maxBufferSize ?? 1024);
  }

  public get bufferedCount(): number {
    return this.buffer.length;
  }

  public get droppedCount(): number {
    return this.droppedSpans;
  }

  public startSpan(
    ctx: ExecutionContext,
    name: string,
    options?: StartSpanOptions
  ): Result<ActiveSpan, ObservabilityError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err({
        code: ctx.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
        message: active.error.message
      });
    }
    if (!name.trim()) {
      return err({ code: "INVALID_ARGUMENT", message: "Span name must not be empty" });
    }

    let startHlc: HlcStamp;
    if (options?.remoteHlc) {
      const merged = this.hlcClock.receive(options.remoteHlc);
      if (!merged.ok) {
        return err({ code: "INVALID_HLC_STAMP", message: `Remote HLC rejected: ${merged.code}` });
      }
      startHlc = merged.value;
    } else {
      startHlc = this.hlcClock.now();
    }

    const decision = this.sampler.shouldSample({
      tenantId: ctx.tenantId,
      name,
      ...(options?.parent !== undefined ? { parentTraceFlags: options.parent.traceFlags } : {}),
      ...(options?.attributes !== undefined ? { attributes: options.attributes } : {})
    });

    const traceId = options?.parent?.traceId ?? this.idGenerator.nextTraceId();
    const spanId = this.idGenerator.nextSpanId();
    const shouldRecord = decision !== "DROP";

    const span = new ActiveSpan({
      traceId,
      spanId,
      parentSpanId: options?.parent?.parentId,
      tenantId: ctx.tenantId,
      name,
      startHlc,
      startWallMs: this.clock.nowMs(),
      shouldRecord,
      attributes: options?.attributes,
      clock: this.clock,
      hlcClock: this.hlcClock,
      onEnd: (record) => {
        if (this.buffer.length >= this.maxBufferSize) {
          this.droppedSpans += 1;
          return;
        }
        this.buffer.push(record);
      }
    });

    return ok(span);
  }

  public async flush(
    ctx: ExecutionContext,
    exporter: SpanExporterPort
  ): Promise<Result<number, ObservabilityError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err({
        code: ctx.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
        message: active.error.message
      });
    }
    if (this.buffer.length === 0) return ok(0);
    const batch = this.buffer.splice(0, this.buffer.length);
    const res = await exporter.exportSpans(ctx, batch);
    if (!res.ok) return res;
    return ok(batch.length);
  }
}

export class InMemorySpanExporter implements SpanExporterPort {
  public readonly exported: SpanRecord[] = [];

  public async exportSpans(
    ctx: ExecutionContext,
    spans: readonly SpanRecord[]
  ): Promise<Result<void, ObservabilityError>> {
    if (ctx.signal?.aborted) {
      return err({ code: "CONTEXT_ABORTED", message: "Export aborted by signal" });
    }
    for (const s of spans) this.exported.push(s);
    return ok(undefined);
  }
}
