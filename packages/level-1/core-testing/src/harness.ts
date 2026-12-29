// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { SeededPrng } from "./prng.js";

export interface TestCaseResult {
  readonly name: string;
  readonly status: "PASS" | "FAIL";
  readonly durationMs: number;
  readonly error?: string;
}

export interface TestSuiteReport {
  readonly suite: string;
  readonly passed: number;
  readonly failed: number;
  readonly totalDurationMs: number;
  readonly cases: readonly TestCaseResult[];
}

export class TestSuiteRunner {
  private readonly tests: Array<{ readonly name: string; readonly fn: () => Promise<void> | void }> = [];
  private readonly clock: ClockProvider;

  public constructor(
    public readonly suiteName: string,
    clock: ClockProvider = new SystemClock()
  ) {
    this.clock = clock;
  }

  public add(name: string, fn: () => Promise<void> | void): void {
    this.tests.push({ name, fn });
  }

  public async run(signal?: AbortSignal): Promise<TestSuiteReport> {
    const suiteStart = this.clock.nowMs();
    const cases: TestCaseResult[] = [];
    let passed = 0;
    let failed = 0;

    for (const tc of this.tests) {
      if (signal?.aborted) {
        failed++;
        cases.push({ name: tc.name, status: "FAIL", durationMs: 0, error: "SUITE_ABORTED" });
        continue;
      }
      const t0 = this.clock.nowMs();
      try {
        await tc.fn();
        passed++;
        cases.push({ name: tc.name, status: "PASS", durationMs: Math.max(0, this.clock.nowMs() - t0) });
      } catch (cause) {
        failed++;
        const msg = cause instanceof Error ? cause.message : String(cause);
        cases.push({
          name: tc.name,
          status: "FAIL",
          durationMs: Math.max(0, this.clock.nowMs() - t0),
          error: String(redactObject(msg))
        });
      }
    }

    return {
      suite: this.suiteName,
      passed,
      failed,
      totalDurationMs: Math.max(0, this.clock.nowMs() - suiteStart),
      cases
    };
  }
}

export interface PropertyCheckSummary {
  readonly seed: number;
  readonly iterations: number;
}

export interface PropertyCheckFailure<T> {
  readonly seed: number;
  readonly iteration: number;
  readonly input: T;
  readonly reason: string;
}

export async function runPropertyCheck<T>(
  prng: SeededPrng,
  iterations: number,
  generate: (prng: SeededPrng, iteration: number) => T,
  predicate: (value: T, iteration: number) => boolean | Promise<boolean>,
  signal?: AbortSignal
): Promise<Result<PropertyCheckSummary, PropertyCheckFailure<T>>> {
  const count = Math.max(0, Math.floor(iterations));
  for (let i = 0; i < count; i++) {
    const input = generate(prng, i);
    if (signal?.aborted) {
      return err({ seed: prng.seed, iteration: i, input: redactObject(input), reason: "ABORTED" });
    }
    try {
      const valid = await predicate(input, i);
      if (!valid) {
        return err({
          seed: prng.seed,
          iteration: i,
          input: redactObject(input),
          reason: "PREDICATE_FAILED"
        });
      }
    } catch (cause) {
      return err({
        seed: prng.seed,
        iteration: i,
        input: redactObject(input),
        reason: cause instanceof Error ? cause.message : String(cause)
      });
    }
  }
  return ok({ seed: prng.seed, iterations: count });
}
