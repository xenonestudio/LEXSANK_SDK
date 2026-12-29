// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import {
  allOfRules,
  createPipeline,
  err,
  mapSchema,
  normalizeValue,
  ok
} from "../../packages/level-1/core-transformation/dist/index.js";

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

await test("Pipeline immutability, determinism, fail-fast & collect-errors", async () => {
  const input = { user_name: "  Ada  ", count: "3" };
  const pipe = createPipeline("p1")
    .pipe({
      id: "map",
      transform: (raw) =>
        mapSchema(raw, [
          { from: "user_name", to: "name", required: true, convert: (v) => ok(String(v).trim()) },
          { from: "count", to: "count", required: true, convert: (v) => ok(Number(v)) },
          { from: "role", to: "role", defaultValue: "member" }
        ])
    })
    .validate(
      allOfRules("check-count", [
        {
          id: "positive",
          check: (v) =>
            v.count > 0
              ? ok(undefined)
              : err({ code: "NEG", stage: "positive", message: "must be > 0", severity: "ERROR" })
        }
      ])
    );

  const r1 = pipe.execute(input);
  const r2 = pipe.execute(input);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.value, r2.value);
  assert.deepEqual(r1.value, { name: "Ada", count: 3, role: "member" });
  assert.deepEqual(r1.executedStages, ["map", "check-count"]);
  assert.equal(input.user_name, "  Ada  "); // original untouched

  const ce = pipe.execute({ user_name: "Ada", count: "-1" }, { mode: "collect-errors" });
  assert.equal(ce.ok, false);
  assert.equal(ce.errors.length, 1);
});

await test("normalizeValue deterministic keys, cycle & proto rejection", async () => {
  const n = normalizeValue({ z: 1, a: undefined, b: { y: 2, x: 3 } });
  assert.equal(n.ok, true);
  assert.deepEqual(Object.keys(n.value), ["b", "z"]);
  assert.deepEqual(Object.keys(n.value.b), ["x", "y"]);

  const cyc = {};
  cyc.self = cyc;
  assert.equal(normalizeValue(cyc).ok, false);

  const poison = JSON.parse('{"__proto__":{"p":1}}');
  assert.equal(normalizeValue(poison).ok, false);
});

console.log(`\nTransformation Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
