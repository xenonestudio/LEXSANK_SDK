// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { compilePolicy, evaluatePolicy } from "../../packages/level-1/core-policy/dist/index.js";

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

const clock = new FixedClock(1_000_000);

await test("compilePolicy: deterministic IR ordering & digest invariance", async () => {
  const rA = { id: "r-low", effect: "allow", priority: 1, condition: { op: "const", value: true } };
  const rB = { id: "r-high", effect: "deny", priority: 10, condition: { op: "eq", left: { op: "var", path: ["user", "banned"] }, right: { kind: "literal", value: true } } };

  const c1 = await compilePolicy("p1", "1.0.0", [rA, rB], { clock });
  const c2 = await compilePolicy("p1", "1.0.0", [rB, rA], { clock });
  assert.equal(c1.ok && c2.ok, true);
  assert.equal(c1.value.digestHex, c2.value.digestHex);
  assert.equal(c1.value.rules[0].id, "r-high");

  // Forbidden prototype key rejected
  const bad = await compilePolicy("p2", "1.0.0", [
    { id: "evil", effect: "allow", priority: 1, condition: { op: "var", path: ["__proto__", "admin"] } }
  ], { clock });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "FORBIDDEN_KEY");
});

await test("evaluatePolicy: concrete deny-overrides & symbolic residualCondition", async () => {
  const rules = [
    {
      id: "allow-region",
      effect: "allow",
      priority: 5,
      obligations: [{ code: "LOG_ACCESS" }],
      condition: {
        op: "eq",
        left: { op: "var", path: ["user", "region"] },
        right: { kind: "literal", value: "us" }
      }
    }
  ];
  const compiled = await compilePolicy("p-sym", "1.0.0", rules, { clock });
  assert.equal(compiled.ok, true);

  const allow = evaluatePolicy(compiled.value, { user: { region: "us" } }, { clock });
  assert.equal(allow.ok && allow.value.outcome, "allow");
  assert.equal(allow.value.obligations[0].code, "LOG_ACCESS");

  const sym = evaluatePolicy(compiled.value, {}, { clock, unknownPaths: ["user.region"] });
  assert.equal(sym.ok && sym.value.outcome, "indeterminate");
  assert.ok(sym.value.residualCondition !== undefined);

  const budgetErr = evaluatePolicy(compiled.value, { user: { region: "us" } }, { clock, sandbox: { maxSteps: 1 } });
  assert.equal(budgetErr.ok, false);
  assert.equal(budgetErr.error.code, "BUDGET_EXCEEDED");
});

console.log(`\nPolicy Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
