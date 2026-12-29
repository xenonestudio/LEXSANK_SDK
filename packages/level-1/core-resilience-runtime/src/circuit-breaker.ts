// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  createEventEnvelope,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import {
  buildTenantResourceKey,
  ResilienceRuntimeError,
  type CircuitBreakerPolicy,
  type CircuitState,
  type ResilienceEventSink,
  type ResilienceKey
} from "./types.js";

interface CircuitRecord {
  state: CircuitState;
  openedAtMs: number;
  failureTimestamps: number[];
  halfOpenSuccesses: number;
  halfOpenInFlight: number;
}

export interface CircuitBreakerOptions {
  readonly policy: CircuitBreakerPolicy;
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
  readonly onEvent?: ResilienceEventSink;
}

export class CircuitBreakerEngine {
  private readonly policy: CircuitBreakerPolicy;
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly onEvent: ResilienceEventSink | undefined;
  private readonly circuits = new Map<string, CircuitRecord>();

  public constructor(options: CircuitBreakerOptions) {
    this.policy = options.policy;
    this.clock = options.clock ?? new SystemClock();
    this.idGenerator = options.idGenerator ?? createIdGenerator(this.clock);
    this.onEvent = options.onEvent;
  }

  public getState(tenantId: string, resourceKey: ResilienceKey): CircuitState {
    const record = this.circuits.get(buildTenantResourceKey(tenantId, resourceKey));
    if (!record) return "CLOSED";
    if (record.state === "OPEN" && this.clock.nowMs() - record.openedAtMs >= this.policy.openDurationMs) {
      return "HALF_OPEN";
    }
    return record.state;
  }

  private getOrCreate(tenantId: string, resourceKey: ResilienceKey): CircuitRecord {
    const k = buildTenantResourceKey(tenantId, resourceKey);
    let record = this.circuits.get(k);
    if (!record) {
      record = {
        state: "CLOSED",
        openedAtMs: 0,
        failureTimestamps: [],
        halfOpenSuccesses: 0,
        halfOpenInFlight: 0
      };
      this.circuits.set(k, record);
    }
    return record;
  }

  private emitTransition(
    context: ExecutionContext,
    resourceKey: ResilienceKey,
    from: CircuitState,
    to: CircuitState,
    reason: string,
    metadata?: Record<string, unknown>
  ): void {
    if (!this.onEvent) return;
    const safePayload = redactObject({
      resourceKey: typeof resourceKey === "string" ? resourceKey : "object_key",
      from,
      to,
      reason,
      ...(metadata ?? {})
    });
    const envRes = createEventEnvelope({
      type: "resilience.circuit.transition",
      payload: safePayload,
      context,
      clock: this.clock,
      idGenerator: this.idGenerator
    });
    if (envRes.ok) {
      this.onEvent(envRes.value);
    }
  }

  private pruneFailures(record: CircuitRecord, now: number): void {
    const cutoff = now - this.policy.rollingWindowMs;
    let firstValid = 0;
    while (firstValid < record.failureTimestamps.length) {
      const ts = record.failureTimestamps[firstValid];
      if (ts !== undefined && ts >= cutoff) break;
      firstValid++;
    }
    if (firstValid > 0) {
      record.failureTimestamps.splice(0, firstValid);
    }
  }

  public async execute<T>(
    context: ExecutionContext,
    resourceKey: ResilienceKey,
    fn: () => Promise<Result<T, ResilienceRuntimeError>>,
    eventMetadata?: Record<string, unknown>
  ): Promise<Result<T, ResilienceRuntimeError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(
        new ResilienceRuntimeError(
          context.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
          ctxCheck.error.message,
          ctxCheck.error.statusCode
        )
      );
    }

    const record = this.getOrCreate(context.tenantId, resourceKey);
    const now = this.clock.nowMs();

    if (record.state === "OPEN") {
      if (now - record.openedAtMs >= this.policy.openDurationMs) {
        record.state = "HALF_OPEN";
        record.halfOpenSuccesses = 0;
        record.halfOpenInFlight = 0;
        this.emitTransition(context, resourceKey, "OPEN", "HALF_OPEN", "open_duration_elapsed", eventMetadata);
      } else {
        return err(
          new ResilienceRuntimeError("CIRCUIT_OPEN", "Circuit breaker is OPEN for tenant resource", 503)
        );
      }
    }

    let isProbe = false;
    if (record.state === "HALF_OPEN") {
      if (record.halfOpenInFlight >= this.policy.halfOpenMaxProbes) {
        return err(
          new ResilienceRuntimeError(
            "HALF_OPEN_PROBE_LIMIT",
            "Half-open probe limit reached for tenant resource",
            503
          )
        );
      }
      isProbe = true;
      record.halfOpenInFlight += 1;
    }

    let result: Result<T, ResilienceRuntimeError>;
    try {
      result = await fn();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Unhandled execution error";
      result = err(new ResilienceRuntimeError("EXECUTION_FAILED", msg, 500));
    } finally {
      if (isProbe) {
        record.halfOpenInFlight = Math.max(0, record.halfOpenInFlight - 1);
      }
    }

    // AbortSignal cancellation must never corrupt circuit state transitions.
    if (context.signal?.aborted) {
      return err(new ResilienceRuntimeError("CONTEXT_ABORTED", "Execution aborted in flight", 499));
    }

    const afterNow = this.clock.nowMs();
    if (result.ok) {
      if (record.state === "HALF_OPEN") {
        record.halfOpenSuccesses += 1;
        if (record.halfOpenSuccesses >= this.policy.successThreshold) {
          record.state = "CLOSED";
          record.failureTimestamps.length = 0;
          record.halfOpenSuccesses = 0;
          this.emitTransition(context, resourceKey, "HALF_OPEN", "CLOSED", "success_threshold_reached", eventMetadata);
        }
      }
      return result;
    }

    if (record.state === "HALF_OPEN") {
      record.state = "OPEN";
      record.openedAtMs = afterNow;
      record.halfOpenSuccesses = 0;
      this.emitTransition(context, resourceKey, "HALF_OPEN", "OPEN", "probe_failed", eventMetadata);
      return result;
    }

    if (record.state === "CLOSED") {
      this.pruneFailures(record, afterNow);
      record.failureTimestamps.push(afterNow);
      if (record.failureTimestamps.length >= this.policy.failureThreshold) {
        record.state = "OPEN";
        record.openedAtMs = afterNow;
        this.emitTransition(context, resourceKey, "CLOSED", "OPEN", "failure_threshold_reached", eventMetadata);
      }
    }

    return result;
  }
}
