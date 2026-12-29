// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  assertSafetyBudget,
  SafetyGuardrailEngine,
  SafetyKillSwitch
} from "../../packages/level-1/core-safety/dist/index.js";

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

await test("assertSafetyBudget blocks deep nesting, cycles, huge strings & proto keys", async () => {
  assert.equal(assertSafetyBudget({ ok: true, list: [1, 2, 3] }).ok, true);

  let deep = { a: 1 };
  for (let i = 0; i < 40; i++) deep = { a: deep };
  assert.equal(assertSafetyBudget(deep, { maxDepth: 10, maxItems: 100, maxStringLength: 100, maxEstimatedBytes: 10000 }).error.code, "SAFETY_BUDGET_EXCEEDED");

  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(assertSafetyBudget(cyclic).error.code, "SAFETY_CIRCULAR_INPUT");

  const poison = JSON.parse('{"__proto__":{"x":1}}');
  assert.equal(assertSafetyBudget(poison).error.code, "SAFETY_UNSAFE_KEY");
});

await test("SafetyGuardrailEngine enforces severity precedence, redaction & AbortSignal", async () => {
  const clock = new FixedClock(1_000_000);
  const engine = new SafetyGuardrailEngine(clock);

  assert.equal(
    engine.registerRule({
      id: "warn-size",
      severity: "medium",
      check: () => ({ violated: true, message: "large payload", context: { token: "secret-123" } })
    }).ok,
    true
  );
  assert.equal(
    engine.registerRule({
      id: "block-policy",
      severity: "high",
      check: (input) => ({ violated: Boolean(input && input.blocked), message: "policy hit" })
    }).ok,
    true
  );
  assert.equal(
    engine.registerRule({ id: "warn-size", severity: "low", check: () => ({ violated: false }) }).ok,
    false
  );

  const warned = engine.evaluate({ blocked: false }, ctx());
  assert.equal(warned.ok, true);
  assert.equal(warned.value.decision, "warn");
  assert.equal(warned.value.allowed, true);
  assert.equal(JSON.stringify(warned.value).includes("secret-123"), false);

  const blocked = engine.evaluate({ blocked: true }, ctx());
  assert.equal(blocked.ok, true);
  assert.equal(blocked.value.decision, "block");
  assert.equal(blocked.value.allowed, false);

  const ac = new AbortController();
  ac.abort();
  assert.equal(engine.evaluate({}, ctx("t1", "c2", ac.signal)).error.code, "SAFETY_ABORTED");
});

await test("SafetyKillSwitch scopes global & tenant emergency halts with history", async () => {
  const clock = new FixedClock(2_000_000);
  const ks = new SafetyKillSwitch(clock, 10);

  assert.equal(ks.assertOperational(ctx("t1")).ok, true);
  assert.equal(ks.trip("t1", "Bearer super_secret_token", ctx("t1")).ok, true);
  assert.equal(ks.isTripped("t1"), true);
  assert.equal(ks.isTripped("t2"), false);
  const blocked = ks.assertOperational(ctx("t1"));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "SAFETY_KILL_SWITCH_ACTIVE");
  assert.equal(blocked.error.message.includes("super_secret_token"), false);

  assert.equal(ks.trip("*", "GLOBAL_MAINT", ctx("admin")).ok, true);
  assert.equal(ks.isTripped("t2"), true);
  assert.equal(ks.reset("*", "DONE", ctx("admin")).ok, true);
  assert.equal(ks.reset("t1", "DONE", ctx("t1")).ok, true);
  assert.equal(ks.assertOperational(ctx("t1")).ok, true);
  assert.equal(ks.getHistory().length, 4);
});

console.log(`\nSafety Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
