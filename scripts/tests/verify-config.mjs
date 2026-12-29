// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  loadConfig,
  mergeConfigLayers,
  resolveEnvironment
} from "../../packages/level-1/core-config/dist/index.js";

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

await test("resolveEnvironment normalizes aliases & rejects unknown", async () => {
  const dev = resolveEnvironment("dev");
  assert.equal(dev.ok && dev.value.resolved, "development");
  const prod = resolveEnvironment("PROD");
  assert.equal(prod.ok && prod.value.isProduction, true);
  assert.equal(prod.ok && prod.value.strictValidation, true);
  assert.equal(resolveEnvironment("mars").ok, false);
});

await test("mergeConfigLayers precedence & prototype pollution block", async () => {
  const res = mergeConfigLayers([
    { sourceId: "env", priority: 20, data: { db: { port: 5433 } } },
    { sourceId: "base", priority: 10, data: { db: { host: "localhost", port: 5432 } } }
  ]);
  assert.equal(res.ok, true);
  assert.deepEqual(res.value.merged, { db: { host: "localhost", port: 5433 } });
  assert.deepEqual(res.value.sources, ["base", "env"]);

  const poison = JSON.parse('{"__proto__":{"polluted":true}}');
  const blocked = mergeConfigLayers([{ sourceId: "evil", priority: 1, data: poison }]);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "CONFIG_FORBIDDEN_KEY");
});

await test("loadConfig coercion, deepFreeze, digestHex & zero secret leakage", async () => {
  const clock = new ManualClock(12_345);
  const schema = {
    port: { kind: "number", required: true },
    debug: { kind: "boolean", required: true },
    apiKey: {
      kind: "string",
      required: true,
      secret: true,
      validate: (v) => (v.length >= 8 ? ok(v) : err(`bad key ${v}`))
    }
  };

  const loaded = await loadConfig({
    schema,
    environment: "staging",
    clock,
    computeDigest: true,
    sources: [
      { id: "defaults", priority: 1, load: () => ok({ sourceId: "defaults", priority: 1, data: { port: "8080", debug: "true" } }) },
      { id: "secrets", priority: 2, load: () => ok({ sourceId: "secrets", priority: 2, data: { apiKey: "super-secret-value" } }) }
    ]
  });

  assert.equal(loaded.ok, true);
  assert.equal(loaded.value.value.port, 8080);
  assert.equal(loaded.value.value.debug, true);
  assert.equal(Object.isFrozen(loaded.value.value), true);
  assert.equal(loaded.value.loadedAtMs, 12_345);
  assert.ok(loaded.value.digestHex && loaded.value.digestHex.length === 64);
  assert.equal(loaded.value.toRedacted().apiKey, "[REDACTED]");

  // Validation error must NOT leak secret value
  const bad = await loadConfig({
    schema,
    sources: [
      { id: "bad", priority: 1, load: () => ok({ sourceId: "bad", priority: 1, data: { port: "", debug: "yes", apiKey: "leakME" } }) }
    ]
  });
  assert.equal(bad.ok, false);
  assert.equal(JSON.stringify(bad.error.issues).includes("leakME"), false);
});

console.log(`\nConfig Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
