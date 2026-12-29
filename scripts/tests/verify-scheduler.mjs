// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  canTransitionJob,
  DeterministicScheduler,
  InMemoryJobStore
} from "../../packages/level-1/core-scheduler/dist/index.js";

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

const ctx = (tenantId = "t1", correlationId = "c1", signal) => ({
  tenantId,
  correlationId,
  ...(signal ? { signal } : {})
});

const defaultRetry = {
  maxAttempts: 2,
  baseDelayMs: 100,
  maxDelayMs: 500,
  backoffFactor: 2,
  jitterRatio: 0
};

await test("Deterministic priority/FIFO ordering & PII redaction", async () => {
  const clock = new ManualClock(1_000);
  const store = new InMemoryJobStore();
  const sched = new DeterministicScheduler({
    clock,
    store,
    maxQueueSize: 10,
    defaultRetryPolicy: defaultRetry,
    defaultLeaseMs: 500,
    workerId: "w-1",
    randomFn: () => 0.5
  });

  const low = await sched.schedule({ topic: "email", payload: { token: "secret-abc" }, priority: 1 }, ctx());
  const high1 = await sched.schedule({ topic: "email", payload: { id: 1 }, priority: 10 }, ctx());
  const high2 = await sched.schedule({ topic: "email", payload: { id: 2 }, priority: 10 }, ctx());
  assert.equal(low.ok && high1.ok && high2.ok, true);
  assert.equal(low.value.payloadCanonicalJson.includes("secret-abc"), false);

  const ticked = await sched.tick(ctx());
  assert.equal(ticked.ok && ticked.value, 3);

  const c1 = await sched.claimNext(ctx());
  const c2 = await sched.claimNext(ctx());
  const c3 = await sched.claimNext(ctx());
  assert.equal(c1.value.jobId, high1.value.jobId);
  assert.equal(c2.value.jobId, high2.value.jobId);
  assert.equal(c3.value.jobId, low.value.jobId);
});

await test("Idempotency per tenant, retry to dead_letter, lease recovery & cancel", async () => {
  const clock = new ManualClock(2_000);
  const store = new InMemoryJobStore();
  const sched = new DeterministicScheduler({
    clock,
    store,
    maxQueueSize: 5,
    defaultRetryPolicy: defaultRetry,
    defaultLeaseMs: 200,
    workerId: "w-1",
    randomFn: () => 0.5
  });

  const j1 = await sched.schedule({ topic: "sync", payload: {}, idempotencyKey: "k1" }, ctx("t1", "c1"));
  assert.equal(j1.ok, true);
  const dup = await sched.schedule({ topic: "sync", payload: {}, idempotencyKey: "k1" }, ctx("t1", "c2"));
  assert.equal(dup.ok, false);
  assert.equal(dup.error.code, "DUPLICATE_IDEMPOTENCY_KEY");

  // Same key allowed for different tenant
  const otherTenant = await sched.schedule({ topic: "sync", payload: {}, idempotencyKey: "k1" }, ctx("t2", "c3"));
  assert.equal(otherTenant.ok, true);

  // Attempt 1 fails -> retry_scheduled
  await sched.tick(ctx("t1"));
  const claimed1 = await sched.claimNext(ctx("t1"));
  const failed1 = await sched.fail(claimed1.value.jobId, { retryable: true, errorCode: "TEMP" }, ctx("t1"));
  assert.equal(failed1.ok && failed1.value.status, "retry_scheduled");

  // Advance clock past backoff -> attempt 2 -> dead_letter
  clock.advanceBy(100);
  await sched.tick(ctx("t1"));
  const claimed2 = await sched.claimNext(ctx("t1"));
  const failed2 = await sched.fail(claimed2.value.jobId, { retryable: true, errorCode: "PERM" }, ctx("t1"));
  assert.equal(failed2.ok && failed2.value.status, "dead_letter");
  assert.equal(canTransitionJob("dead_letter", "queued"), false);

  // Lease recovery
  const jLease = await sched.schedule({ topic: "work", payload: {} }, ctx("t1"));
  await sched.tick(ctx("t1"));
  await sched.claimNext(ctx("t1"), 100);
  clock.advanceBy(100);
  const rec = await sched.recoverExpiredLeases(ctx("t1"));
  assert.equal(rec.ok && rec.value, 1);
  assert.equal((await store.findById(jLease.value.jobId, ctx("t1"))).value.status, "retry_scheduled");

  // Cancel
  const cancelled = await sched.cancel(jLease.value.jobId, ctx("t1"));
  assert.equal(cancelled.ok && cancelled.value.status, "cancelled");
});

await test("Queue capacity saturation & AbortSignal", async () => {
  const clock = new ManualClock(5_000);
  const store = new InMemoryJobStore();
  const sched = new DeterministicScheduler({
    clock,
    store,
    maxQueueSize: 1,
    defaultRetryPolicy: defaultRetry,
    defaultLeaseMs: 100,
    workerId: "w-1"
  });

  await sched.schedule({ topic: "a", payload: {} }, ctx());
  await sched.schedule({ topic: "b", payload: {} }, ctx());
  const ov = await sched.tick(ctx());
  assert.equal(ov.ok, false);
  assert.equal(ov.error.code, "QUEUE_CAPACITY_EXCEEDED");

  const ac = new AbortController();
  ac.abort();
  const ab = await sched.schedule({ topic: "c", payload: {} }, ctx("t1", "c1", ac.signal));
  assert.equal(ab.ok, false);
  assert.equal(ab.error.code, "EXECUTION_ABORTED");
});

console.log(`\nScheduler Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
