// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export type CircuitFailureKind =
  | "HTTP_5XX"
  | "RATE_LIMITED_429"
  | "TTFT_TIMEOUT"
  | "TBT_STALL_TIMEOUT"
  | "TRANSPORT_DISCONNECTED"
  | "PEER_OVERLOADED";

export interface CircuitBreakerConfig {
  readonly endpointId: string;
  readonly windowSizeMs: number;
  readonly minSampleCount: number;
  readonly failureRateThreshold: number;
  readonly slowCallRateThreshold: number;
  readonly slowTtftThresholdMs: number;
  readonly maxConsecutiveTimeouts: number;
  readonly baseOpenDurationMs: number;
  readonly maxOpenDurationMs: number;
  readonly halfOpenMaxProbes: number;
  readonly halfOpenSuccessThreshold: number;
}

export interface CircuitBreakerError {
  readonly code: "CIRCUIT_OPEN" | "HALF_OPEN_PROBE_SATURATED";
  readonly endpointId: string;
  readonly retryAfterMs: number;
}

interface Sample {
  readonly atMs: number;
  readonly failed: boolean;
  readonly ttftMs: number;
}

export class HybridCircuitBreaker {
  readonly #config: CircuitBreakerConfig;
  readonly #clock: ClockProvider;
  readonly #samples: Sample[] = [];
  #state: CircuitState = "CLOSED";
  #openedAtMs = 0;
  #openCount = 0;
  #consecutiveTimeouts = 0;
  #halfOpenProbes = 0;
  #halfOpenSuccesses = 0;

  constructor(config: CircuitBreakerConfig, clock?: ClockProvider) {
    this.#config = config;
    this.#clock = clock ?? new SystemClock();
  }

  public get state(): CircuitState {
    return this.#state;
  }

  public allowRequest(): Result<void, CircuitBreakerError> {
    const now = this.#clock.nowMs();
    if (this.#state === "OPEN") {
      const openDuration = this.#currentOpenDurationMs();
      const elapsed = now - this.#openedAtMs;
      if (elapsed < openDuration) {
        return err({
          code: "CIRCUIT_OPEN",
          endpointId: this.#config.endpointId,
          retryAfterMs: openDuration - elapsed,
        });
      }
      this.#state = "HALF_OPEN";
      this.#halfOpenProbes = 0;
      this.#halfOpenSuccesses = 0;
    }

    if (this.#state === "HALF_OPEN") {
      if (this.#halfOpenProbes >= this.#config.halfOpenMaxProbes) {
        return err({
          code: "HALF_OPEN_PROBE_SATURATED",
          endpointId: this.#config.endpointId,
          retryAfterMs: 250,
        });
      }
      this.#halfOpenProbes++;
    }
    return ok(undefined);
  }

  public recordSuccess(ttftMs: number): void {
    const now = this.#clock.nowMs();
    this.#consecutiveTimeouts = 0;
    this.#pushSample({ atMs: now, failed: false, ttftMs });
    if (this.#state === "HALF_OPEN") {
      this.#halfOpenProbes = Math.max(0, this.#halfOpenProbes - 1);
      this.#halfOpenSuccesses++;
      if (this.#halfOpenSuccesses >= this.#config.halfOpenSuccessThreshold) {
        this.#state = "CLOSED";
        this.#openCount = 0;
        this.#halfOpenProbes = 0;
        this.#halfOpenSuccesses = 0;
      }
    }
  }

  public recordFailure(kind: CircuitFailureKind, ttftMs = 0): void {
    const now = this.#clock.nowMs();
    if (kind === "TTFT_TIMEOUT" || kind === "TBT_STALL_TIMEOUT") {
      this.#consecutiveTimeouts++;
    } else {
      this.#consecutiveTimeouts = 0;
    }
    this.#pushSample({ atMs: now, failed: true, ttftMs });

    if (this.#state === "HALF_OPEN") {
      this.#tripOpen(now);
      return;
    }

    if (this.#consecutiveTimeouts >= this.#config.maxConsecutiveTimeouts) {
      this.#tripOpen(now);
      return;
    }

    this.#prune(now);
    if (this.#samples.length >= this.#config.minSampleCount) {
      const failCount = this.#samples.filter((s) => s.failed).length;
      const slowCount = this.#samples.filter((s) => s.ttftMs >= this.#config.slowTtftThresholdMs).length;
      const failRate = failCount / this.#samples.length;
      const slowRate = slowCount / this.#samples.length;
      if (
        failRate >= this.#config.failureRateThreshold ||
        slowRate >= this.#config.slowCallRateThreshold
      ) {
        this.#tripOpen(now);
      }
    }
  }

  #tripOpen(now: number): void {
    this.#state = "OPEN";
    this.#openedAtMs = now;
    this.#openCount++;
  }

  #currentOpenDurationMs(): number {
    return Math.min(
      this.#config.baseOpenDurationMs * 2 ** Math.max(0, this.#openCount - 1),
      this.#config.maxOpenDurationMs
    );
  }

  #pushSample(sample: Sample): void {
    this.#samples.push(sample);
    this.#prune(sample.atMs);
  }

  #prune(now: number): void {
    const cutoff = now - this.#config.windowSizeMs;
    let expired = 0;
    while (expired < this.#samples.length && this.#samples[expired]!.atMs < cutoff) {
      expired++;
    }
    if (expired > 0) this.#samples.splice(0, expired);
  }
}
