// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { evaluateExpression } from "../../packages/level-1/core-eval/dist/index.js";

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

await test("Arithmetic, ternary, logic & currency precision (IVA 16%, BCV)", async () => {
  assert.equal(evaluateExpression("2 + 3 * 4").value, 14);
  assert.equal(evaluateExpression("price >= 20 ? iva16(price) : price", { price: 20 }).value, 23.2);
  assert.equal(evaluateExpression("iva16(15)").value, 17.4);
  assert.equal(evaluateExpression("iva16(40)").value, 46.4);
  assert.equal(evaluateExpression("toBcv(15, 36.5)").value, 547.5);
  assert.equal(evaluateExpression("10 / 0").error.code, "DIVISION_BY_ZERO");
});

await test("Sandbox blocks forbidden globals, proto, unknown fn & enforces bounds", async () => {
  assert.equal(evaluateExpression("globalThis").error.code, "FORBIDDEN_IDENTIFIER");
  assert.equal(evaluateExpression("a.__proto__.polluted", { a: {} }).error.code, "FORBIDDEN_IDENTIFIER");
  assert.equal(evaluateExpression("process").error.code, "FORBIDDEN_IDENTIFIER");
  assert.equal(evaluateExpression("danger(1)").error.code, "UNKNOWN_FUNCTION");
  assert.equal(evaluateExpression("1 + 2 + 3", {}, { limits: { maxSteps: 2 } }).error.code, "BUDGET_EXCEEDED");

  const ac = new AbortController();
  ac.abort();
  assert.equal(evaluateExpression("1 + 1", {}, { signal: ac.signal }).error.code, "ABORTED");
});

console.log(`\nEval Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
