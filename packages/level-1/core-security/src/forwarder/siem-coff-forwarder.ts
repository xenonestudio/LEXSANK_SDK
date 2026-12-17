// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { CoffSecurityEnvelope } from "./coff-packager.js";

export interface SiemSinkPort {
  readonly sinkId: string;
  send(envelope: CoffSecurityEnvelope): Promise<boolean>;
}

export interface DeadLetterSinkPort {
  write(envelope: CoffSecurityEnvelope, reason: string): Promise<void> | void;
}

export interface ForwarderPolicyConfig {
  readonly maxRetries: number;
  readonly baseBackoffMs: number;
  readonly maxBackoffMs: number;
  readonly circuitFailureThreshold: number;
  readonly circuitResetMs: number;
}

export const DEFAULT_FORWARDER_POLICY: ForwarderPolicyConfig = Object.freeze({
  maxRetries: 3,
  baseBackoffMs: 250,
  maxBackoffMs: 4000,
  circuitFailureThreshold: 5,
  circuitResetMs: 30_000,
});

interface CircuitState {
  failures: number;
  openedAtMs?: number;
}

export class SiemCoffForwarderEngine {
  readonly #sink: SiemSinkPort;
  readonly #dlq: DeadLetterSinkPort;
  readonly #policy: ForwarderPolicyConfig;
  readonly #clock: ClockProvider;
  readonly #circuit: CircuitState = { failures: 0 };
  #lcgState = 0x13579bdf;

  constructor(
    sink: SiemSinkPort,
    dlq: DeadLetterSinkPort,
    policy: ForwarderPolicyConfig = DEFAULT_FORWARDER_POLICY,
    clock?: ClockProvider
  ) {
    this.#sink = sink;
    this.#dlq = dlq;
    this.#policy = policy;
    this.#clock = clock ?? new SystemClock();
  }

  public async forward(envelope: CoffSecurityEnvelope): Promise<{ delivered: boolean; attempts: number }> {
    const now = this.#clock.nowMs();
    if (this.#circuit.openedAtMs !== undefined) {
      if (now - this.#circuit.openedAtMs < this.#policy.circuitResetMs) {
        await this.#dlq.write(envelope, "CIRCUIT_OPEN");
        return { delivered: false, attempts: 0 };
      }
      delete this.#circuit.openedAtMs;
      this.#circuit.failures = 0;
    }

    let attempts = 0;
    while (attempts <= this.#policy.maxRetries) {
      attempts++;
      try {
        const ok = await this.#sink.send(envelope);
        if (ok) {
          this.#circuit.failures = 0;
          return { delivered: true, attempts };
        }
      } catch {
        // Reintentar con backoff exponencial + jitter LCG determinista
      }
      if (attempts <= this.#policy.maxRetries) {
        const expDelay = Math.min(
          this.#policy.baseBackoffMs * 2 ** (attempts - 1),
          this.#policy.maxBackoffMs
        );
        const jitter = this.#nextJitter(Math.floor(expDelay * 0.25));
        await new Promise((resolve) => setTimeout(resolve, expDelay + jitter));
      }
    }

    this.#circuit.failures++;
    if (this.#circuit.failures >= this.#policy.circuitFailureThreshold) {
      this.#circuit.openedAtMs = this.#clock.nowMs();
    }
    await this.#dlq.write(envelope, "MAX_RETRIES_EXCEEDED");
    return { delivered: false, attempts };
  }

  #nextJitter(max: number): number {
    if (max <= 0) return 0;
    this.#lcgState = (Math.imul(this.#lcgState, 1664525) + 1013904223) >>> 0;
    return this.#lcgState % (max + 1);
  }
}
