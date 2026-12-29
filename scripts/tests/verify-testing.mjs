// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  createAbortableContext,
  createTestContext,
  runPropertyCheck,
  SeededPrng,
  TestSuiteRunner,
  unwrapErr,
  unwrapOk
} from "../../packages/level-1/core-testing/dist/index.js";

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

await test("SeededPrng determinism across identical seeds", async () => {
  const a = new SeededPrng(42);
  const b = new SeededPrng(42);
  const seqA = Array.from({ length: 10 }, () => a.nextInt(1, 100));
  const seqB = Array.from({ length: 10 }, () => b.nextInt(1, 100));
  assert.deepEqual(seqA, seqB);
  assert.equal(a.nextAsciiString(12).length, 12);
  assert.deepEqual(new SeededPrng(7).shuffle([1, 2, 3, 4]), new SeededPrng(7).shuffle([1, 2, 3, 4]));
});

await test("Test context helpers & Result unwrap assertions", async () => {
  const ctx = createTestContext({ tenantId: "t-9", actorId: "u-1" });
  assert.equal(ctx.tenantId, "t-9");
  assert.equal(ctx.actorId, "u-1");

  const abortable = createAbortableContext();
  assert.equal(abortable.signal.aborted, false);
  abortable.abort();
  assert.equal(abortable.signal.aborted, true);

  assert.equal(unwrapOk(ok(123)), 123);
  assert.equal(unwrapErr(err({ code: "BAD", message: "nope" }), "BAD").code, "BAD");
});

await test("TestSuiteRunner isolation, redaction & runPropertyCheck", async () => {
  const clock = new ManualClock(1000);
  const runner = new TestSuiteRunner("sample", clock);
  runner.add("ok-case", () => {
    clock.advanceBy(5);
  });
  runner.add("fail-case", () => {
    throw new Error("Bearer secret_token_abc");
  });
  const report = await runner.run();
  assert.equal(report.passed, 1);
  assert.equal(report.failed, 1);
  assert.equal(report.cases[1].error.includes("secret_token_abc"), false);

  const propOk = await runPropertyCheck(
    new SeededPrng(99),
    500,
    (p) => p.nextInt(0, 1000),
    (n) => n >= 0 && n <= 1000
  );
  assert.equal(propOk.ok, true);

  const propFail = await runPropertyCheck(
    new SeededPrng(99),
    50,
    (p) => ({ token: "secret-val", n: p.nextInt(0, 100) }),
    (v) => v.n < 5
  );
  assert.equal(propFail.ok, false);
  assert.equal(JSON.stringify(propFail.error).includes("secret-val"), false);
});

console.log(`\nTesting Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
