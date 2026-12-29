// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  canTransitionWorker,
  WorkerSupervisor
} from "../../packages/level-1/core-worker/dist/index.js";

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

const makeAdapter = (handler) => ({
  runtimeId: "mock-rt",
  async initialize() { return ok(undefined); },
  async execute(task, _p, _b, signal) { return handler(task, signal); },
  async heartbeat() { return ok({ ok: true }); },
  async terminate() { return ok(undefined); }
});

await test("Lifecycle transitions, capability allowlist & idempotency", async () => {
  assert.equal(canTransitionWorker("IDLE", "READY"), false);
  assert.equal(canTransitionWorker("IDLE", "INITIALIZING"), true);
  assert.equal(canTransitionWorker("TERMINATED", "READY"), false);

  const clock = new ManualClock(1_000);
  let execCount = 0;
  const events = [];
  const sup = new WorkerSupervisor({
    workerId: "w-1",
    clock,
    adapter: makeAdapter(async (t) => { execCount++; return ok({ echoed: t.payload }); }),
    policy: { allowNetwork: false, allowFileSystem: false, allowedCapabilities: ["math"], singleUse: false },
    budget: { maxConcurrency: 2, maxQueueSize: 2, maxInputBytes: 256, maxOutputBytes: 256, timeoutMs: 500, maxRetries: 1 },
    allowedTaskPatterns: ["compute:*"],
    eventSink: { emit: (type, payload) => events.push({ type, payload }) }
  });

  const init = await sup.initialize(ctx());
  assert.equal(init.ok, true);
  assert.equal(sup.health().state, "READY");

  const denied = await sup.submit({ taskId: "x1", taskType: "net:fetch", payload: {}, context: ctx() }, ctx());
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "WORKER_CAPABILITY_DENIED");

  const r1 = await sup.submit({ taskId: "t1", taskType: "compute:sum", idempotencyKey: "k1", payload: { n: 5 }, context: ctx() }, ctx());
  const r2 = await sup.submit({ taskId: "t2", taskType: "compute:sum", idempotencyKey: "k1", payload: { n: 5 }, context: ctx() }, ctx());
  assert.equal(r1.ok && r2.ok, true);
  assert.equal(execCount, 1);
  assert.equal(sup.health().completedTasks, 1);
  assert.ok(events.some((e) => e.type === "worker.task_completed"));

  const term = await sup.terminate("shutdown", ctx());
  assert.equal(term.ok, true);
  assert.equal(sup.health().state, "TERMINATED");
});

await test("Payload size limit, cycle rejection & AbortSignal", async () => {
  const clock = new ManualClock(2_000);
  const sup = new WorkerSupervisor({
    workerId: "w-2",
    clock,
    adapter: makeAdapter(async () => ok({ ok: true })),
    policy: { allowNetwork: false, allowFileSystem: false, allowedCapabilities: [], singleUse: false },
    budget: { maxConcurrency: 1, maxQueueSize: 0, maxInputBytes: 64, maxOutputBytes: 64, timeoutMs: 100, maxRetries: 0 },
    allowedTaskPatterns: ["job:*"]
  });
  await sup.initialize(ctx());

  const big = await sup.submit({ taskId: "b1", taskType: "job:big", payload: { s: "x".repeat(200) }, context: ctx() }, ctx());
  assert.equal(big.ok, false);
  assert.equal(big.error.code, "WORKER_PAYLOAD_TOO_LARGE");

  const cyclic = {};
  cyclic.self = cyclic;
  const cycRes = await sup.submit({ taskId: "c1", taskType: "job:cyc", payload: cyclic, context: ctx() }, ctx());
  assert.equal(cycRes.ok, false);
  assert.equal(cycRes.error.code, "WORKER_INVALID_SPEC");

  const ac = new AbortController();
  ac.abort();
  const abRes = await sup.submit({ taskId: "a1", taskType: "job:ab", payload: {}, context: ctx("t1", "c1", ac.signal) }, ctx("t1", "c1", ac.signal));
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "WORKER_ABORTED");
});

console.log(`\nWorker Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
