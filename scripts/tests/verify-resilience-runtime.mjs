// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  BackpressureController,
  CircuitBreakerEngine,
  FlowController,
  RateLimiter,
  ResiliencePipeline,
  ResilienceRuntimeError,
  RetryOrchestrator
} from "../../packages/level-1/core-resilience-runtime/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

const makeCtx = (tenantId, correlationId, signal) => ({
  tenantId,
  correlationId,
  ...(signal ? { signal } : {})
});

const transientErr = (msg = "transient") =>
  err(new ResilienceRuntimeError("EXECUTION_FAILED", msg, 503));

// --- CircuitBreakerEngine (CB-01..CB-07) ---
await test("CB-01..CB-03 & CB-05..CB-07: CircuitBreaker lifecycle, isolation, redaction, abort", async () => {
  const clock = new ManualClock(1_000_000);
  const events = [];
  const cb = new CircuitBreakerEngine({
    clock,
    onEvent: (ev) => events.push(ev),
    policy: {
      failureThreshold: 2,
      successThreshold: 2,
      rollingWindowMs: 5_000,
      openDurationMs: 10_000,
      halfOpenMaxProbes: 1
    }
  });

  // CB-01: CLOSED -> OPEN
  await cb.execute(makeCtx("t-A", "c1"), "svc", async () => transientErr(), { secret: "top-secret-123" });
  assert.equal(cb.getState("t-A", "svc"), "CLOSED");
  await cb.execute(makeCtx("t-A", "c2"), "svc", async () => transientErr(), { secret: "top-secret-123" });
  assert.equal(cb.getState("t-A", "svc"), "OPEN");

  // CB-01 reject while OPEN
  const blocked = await cb.execute(makeCtx("t-A", "c3"), "svc", async () => ok(1));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "CIRCUIT_OPEN");

  // CB-02: tenant-B unaffected
  const bRes = await cb.execute(makeCtx("t-B", "c4"), "svc", async () => ok("ok-b"));
  assert.equal(bRes.ok, true);
  assert.equal(cb.getState("t-B", "svc"), "CLOSED");

  // CB-06: redacted event payload
  assert.ok(events.length >= 1);
  assert.notEqual(events[0].payload.secret, "top-secret-123");

  // CB-03: OPEN -> HALF_OPEN after openDurationMs
  clock.advanceBy(10_000);
  assert.equal(cb.getState("t-A", "svc"), "HALF_OPEN");

  // CB-05: 2 successes -> CLOSED
  const p1 = await cb.execute(makeCtx("t-A", "c5"), "svc", async () => ok(1));
  assert.equal(p1.ok, true);
  assert.equal(cb.getState("t-A", "svc"), "HALF_OPEN");
  const p2 = await cb.execute(makeCtx("t-A", "c6"), "svc", async () => ok(2));
  assert.equal(p2.ok, true);
  assert.equal(cb.getState("t-A", "svc"), "CLOSED");

  // CB-05: probe failure reopens
  await cb.execute(makeCtx("t-A", "c7"), "svc", async () => transientErr());
  await cb.execute(makeCtx("t-A", "c8"), "svc", async () => transientErr());
  clock.advanceBy(10_000);
  await cb.execute(makeCtx("t-A", "c9"), "svc", async () => transientErr());
  assert.equal(cb.getState("t-A", "svc"), "OPEN");

  // CB-07: abort in flight does not corrupt state
  const ac = new AbortController();
  const abRes = await cb.execute(makeCtx("t-B", "c10", ac.signal), "svc", async () => {
    ac.abort();
    return transientErr();
  });
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "CONTEXT_ABORTED");
  assert.equal(cb.getState("t-B", "svc"), "CLOSED");
});

await test("CB-04: halfOpenMaxProbes enforced under concurrency", async () => {
  const clock = new ManualClock(1_000);
  const cb = new CircuitBreakerEngine({
    clock,
    policy: { failureThreshold: 1, successThreshold: 1, rollingWindowMs: 1_000, openDurationMs: 1_000, halfOpenMaxProbes: 1 }
  });
  await cb.execute(makeCtx("t", "1"), "r", async () => transientErr());
  clock.advanceBy(1_000);

  let releaseProbe;
  const gate = new Promise((r) => { releaseProbe = r; });
  const first = cb.execute(makeCtx("t", "2"), "r", async () => {
    await gate;
    return ok("done");
  });
  const second = await cb.execute(makeCtx("t", "3"), "r", async () => ok("overflow"));
  assert.equal(second.ok, false);
  assert.equal(second.error.code, "HALF_OPEN_PROBE_LIMIT");
  releaseProbe();
  const firstRes = await first;
  assert.equal(firstRes.ok, true);
  assert.equal(cb.getState("t", "r"), "CLOSED");
});

// --- FlowController (FC-01..FC-06) ---
await test("FC-01..FC-06: FlowController concurrency, queue depth, timeout, abort, idempotent release, priority", async () => {
  const clock = new ManualClock(5_000);
  const fc = new FlowController({
    clock,
    policy: { maxConcurrent: 1, maxQueueDepth: 2, queueTimeoutMs: 500, fairnessStrategy: "PRIORITY" }
  });

  // FC-01 & FC-05: idempotent double release
  const p1 = await fc.acquire(makeCtx("t1", "1"), 1);
  assert.equal(p1.ok, true);
  assert.equal(fc.getActiveCount("t1"), 1);

  // FC-06: enqueue low and high priority
  const order = [];
  const lowWait = fc.acquire(makeCtx("t1", "low"), 1).then((r) => { if (r.ok) { order.push("low"); r.value.release(); } return r; });
  const highWait = fc.acquire(makeCtx("t1", "high"), 10).then((r) => { if (r.ok) { order.push("high"); r.value.release(); } return r; });

  // FC-02: reject overflow
  const overflow = await fc.acquire(makeCtx("t1", "ov"), 5);
  assert.equal(overflow.ok, false);
  assert.equal(overflow.error.code, "BULKHEAD_SATURATED");

  p1.value.release();
  p1.value.release(); // idempotent double release
  await Promise.all([lowWait, highWait]);
  assert.deepEqual(order, ["high", "low"]);
  assert.equal(fc.getActiveCount("t1"), 0);

  // FC-03: queue timeout with ManualClock
  const hold = await fc.acquire(makeCtx("t2", "h"));
  const waiterTimeout = fc.acquire(makeCtx("t2", "w"));
  clock.advanceBy(500);
  assert.equal(fc.pruneExpiredTimeouts("t2"), 1);
  const wtRes = await waiterTimeout;
  assert.equal(wtRes.ok, false);
  assert.equal(wtRes.error.code, "QUEUE_TIMEOUT");

  // FC-04: abort while queued releases slot
  const ac = new AbortController();
  const waiterAbort = fc.acquire(makeCtx("t2", "ab", ac.signal));
  assert.equal(fc.getQueueDepth("t2"), 1);
  ac.abort();
  const abRes = await waiterAbort;
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "CONTEXT_ABORTED");
  assert.equal(fc.getQueueDepth("t2"), 0);
  hold.value.release();
});

// --- BackpressureController (BP-01..BP-06) ---
await test("BP-01..BP-06: Backpressure pressure bounds, strategies, hysteresis, throttle abort", async () => {
  // BP-01, BP-02, BP-06: REJECT_FAST + hysteresis
  const bpReject = new BackpressureController({ maxCapacity: 4, highWatermark: 3, lowWatermark: 1, strategy: "REJECT_FAST" });
  assert.equal(bpReject.getPressure(), 0);
  assert.equal(bpReject.tryEnqueue("a").ok, true);
  assert.equal(bpReject.tryEnqueue("b").ok, true);
  assert.equal(bpReject.tryEnqueue("c").ok, true);
  assert.equal(bpReject.isSaturated, true);
  assert.ok(bpReject.getPressure() >= 0 && bpReject.getPressure() <= 1);
  const rej = bpReject.tryEnqueue("d");
  assert.equal(rej.ok, false);
  assert.equal(rej.error.code, "BACKPRESSURE_SATURATED");
  bpReject.dequeue(); // size=2 (> lowWatermark=1)
  assert.equal(bpReject.isSaturated, true);
  bpReject.dequeue(); // size=1 (<= lowWatermark=1)
  assert.equal(bpReject.isSaturated, false);

  // BP-03: DROP_OLDEST
  const bpOld = new BackpressureController({ maxCapacity: 2, highWatermark: 2, lowWatermark: 1, strategy: "DROP_OLDEST" });
  bpOld.tryEnqueue(1);
  bpOld.tryEnqueue(2);
  const rOld = bpOld.tryEnqueue(3);
  assert.equal(rOld.ok, true);
  assert.equal(rOld.value.droppedItem, 1);
  assert.deepEqual(bpOld.snapshot(), [2, 3]);

  // BP-04: DROP_NEWEST
  const bpNew = new BackpressureController({ maxCapacity: 2, highWatermark: 2, lowWatermark: 1, strategy: "DROP_NEWEST" });
  bpNew.tryEnqueue(1);
  bpNew.tryEnqueue(2);
  const rNew = bpNew.tryEnqueue(3);
  assert.equal(rNew.ok, true);
  assert.equal(rNew.value.accepted, false);
  assert.equal(rNew.value.droppedItem, 3);
  assert.deepEqual(bpNew.snapshot(), [1, 2]);

  // BP-05: THROTTLE_PRODUCER + AbortSignal
  const bpThrot = new BackpressureController({ maxCapacity: 2, highWatermark: 1, lowWatermark: 0, strategy: "THROTTLE_PRODUCER" });
  await bpThrot.enqueue(makeCtx("t", "1"), "x");
  const ac = new AbortController();
  const waitP = bpThrot.enqueue(makeCtx("t", "2", ac.signal), "y");
  ac.abort();
  const thRes = await waitP;
  assert.equal(thRes.ok, false);
  assert.equal(thRes.error.code, "CONTEXT_ABORTED");
});

// --- RetryOrchestrator (RO-01..RO-06) ---
await test("RO-01..RO-06: RetryOrchestrator non-retryable, backoff, budgets, abort, idempotency", async () => {
  const clock = new ManualClock(10_000);
  const sleeps = [];
  const ro = new RetryOrchestrator({
    clock,
    randomFn: () => 0.5,
    sleepFn: async (ms, signal) => {
      if (signal?.aborted) return err("aborted");
      sleeps.push(ms);
      clock.advanceBy(ms);
      return ok(undefined);
    },
    policy: {
      maxAttempts: 4,
      baseDelayMs: 10,
      maxDelayMs: 100,
      jitterFactor: 0,
      retryBudgetPerTenant: 2,
      globalRetryBudget: 3
    }
  });

  // RO-01: non-retryable aborts at attempt 1
  let attempts = 0;
  const nr = await ro.execute(makeCtx("t1", "nr"), async () => { attempts++; return transientErr(); }, { isRetryable: () => false });
  assert.equal(nr.ok, false);
  assert.equal(attempts, 1);

  // RO-02 & RO-03: retries with deterministic backoff and tenant budget exhaustion
  const delays = await ro.execute(makeCtx("t1", "b1"), async () => transientErr());
  assert.equal(delays.ok, false);
  assert.equal(delays.error.code, "RETRY_BUDGET_EXHAUSTED");
  assert.deepEqual(sleeps, [10, 20]);
  assert.equal(ro.getTenantRetriesUsed("t1"), 2);

  // RO-05: idempotency avoids double execution
  let runs = 0;
  const id1 = await ro.execute(makeCtx("t2", "i1"), async () => { runs++; return ok("saved"); }, { idempotencyKey: "op-1" });
  const id2 = await ro.execute(makeCtx("t2", "i2"), async () => { runs++; return ok("dup"); }, { idempotencyKey: "op-1" });
  assert.equal(id1.ok && id1.value, "saved");
  assert.equal(id2.ok && id2.value, "saved");
  assert.equal(runs, 1);

  // RO-04: abort before sleep
  const ac = new AbortController();
  const abRes = await ro.execute(makeCtx("t2", "ab", ac.signal), async () => {
    ac.abort();
    return transientErr();
  });
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "CONTEXT_ABORTED");

  // RO-06: global retry budget cap
  const gRes = await ro.execute(makeCtx("t3", "g1"), async () => transientErr());
  assert.equal(gRes.ok, false);
  assert.equal(gRes.error.code, "RETRY_BUDGET_EXHAUSTED");
  assert.equal(ro.getGlobalRetriesUsed(), 3);
});

// --- RateLimiter (RL-01..RL-06) ---
await test("RL-01..RL-06: RateLimiter TokenBucket & SlidingWindow canonical keys and atomic cost", async () => {
  const clock = new ManualClock(0);
  const tb = new RateLimiter({
    clock,
    policy: { algorithm: "TOKEN_BUCKET", capacity: 3, refillRatePerSec: 1, windowMs: 1_000 }
  });

  // RL-05: equivalent objects share bucket
  const d1 = tb.check({ a: 1, b: 2 });
  const d2 = tb.check({ b: 2, a: 1 });
  assert.equal(d1.allowed, true);
  assert.equal(d1.retryAfterMs, 0);
  assert.equal(d2.allowed, true);
  assert.equal(d2.remaining, 1);

  // RL-04: atomic cost > remaining does not partially consume
  const dCost = tb.check({ a: 1, b: 2 }, 2);
  assert.equal(dCost.allowed, false);
  assert.equal(dCost.remaining, 1);
  assert.ok(dCost.retryAfterMs >= 999);

  // RL-02: deterministic refill
  clock.advanceBy(1_000);
  const dRefill = tb.check({ a: 1, b: 2 }, 2);
  assert.equal(dRefill.allowed, true);
  assert.equal(dRefill.remaining, 0);

  // RL-03: Sliding Window expiry
  const sw = new RateLimiter({
    clock,
    policy: { algorithm: "SLIDING_WINDOW", capacity: 2, refillRatePerSec: 1, windowMs: 1_000 }
  });
  assert.equal(sw.check("k").allowed, true);
  assert.equal(sw.check("k").allowed, true);
  const blocked = sw.check("k");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 1_000);
  clock.advanceBy(1_001);
  const freed = sw.check("k");
  assert.equal(freed.allowed, true);
  assert.equal(freed.retryAfterMs, 0);
});

// --- End-to-End Pipeline ---
await test("E2E Pipeline: RateLimiter -> CircuitBreaker -> FlowController -> Backpressure -> RetryOrchestrator", async () => {
  const clock = new ManualClock(50_000);
  const pipeline = new ResiliencePipeline({
    rateLimiter: new RateLimiter({ clock, policy: { algorithm: "TOKEN_BUCKET", capacity: 5, refillRatePerSec: 1, windowMs: 1_000 } }),
    circuitBreaker: new CircuitBreakerEngine({
      clock,
      policy: { failureThreshold: 2, successThreshold: 1, rollingWindowMs: 5_000, openDurationMs: 5_000, halfOpenMaxProbes: 1 }
    }),
    flowController: new FlowController({
      clock,
      policy: { maxConcurrent: 2, maxQueueDepth: 2, queueTimeoutMs: 1_000, fairnessStrategy: "FIFO" }
    }),
    backpressure: new BackpressureController({ maxCapacity: 4, highWatermark: 3, lowWatermark: 1, strategy: "REJECT_FAST" }),
    retryOrchestrator: new RetryOrchestrator({
      clock,
      sleepFn: async (ms) => { clock.advanceBy(ms); return ok(undefined); },
      policy: { maxAttempts: 2, baseDelayMs: 10, maxDelayMs: 50, jitterFactor: 0, retryBudgetPerTenant: 2 }
    })
  });

  // Healthy tenant succeeds after 1 transient retry
  let calls = 0;
  const okRes = await pipeline.execute(makeCtx("healthy", "req-1"), "api", async () => {
    calls++;
    return calls === 1 ? transientErr() : ok("pong");
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.value, "pong");

  // Noisy tenant trips circuit breaker without impacting healthy tenant
  await pipeline.execute(makeCtx("noisy", "n1"), "api", async () => transientErr());
  await pipeline.execute(makeCtx("noisy", "n2"), "api", async () => transientErr());
  const openRes = await pipeline.execute(makeCtx("noisy", "n3"), "api", async () => ok("blocked"));
  assert.equal(openRes.ok, false);
  assert.equal(openRes.error.code, "CIRCUIT_OPEN");

  const healthyAgain = await pipeline.execute(makeCtx("healthy", "req-2"), "api", async () => ok("still-up"));
  assert.equal(healthyAgain.ok, true);
});

console.log(`\nResilience Runtime Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
