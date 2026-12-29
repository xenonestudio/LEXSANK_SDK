// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  checkSchemaCompatibility,
  deserializeContract,
  SchemaRegistry,
  serializeContract,
  validateSchema
} from "../../packages/level-1/core-schema/dist/index.js";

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

const userV1 = {
  id: "user",
  version: "1.0.0",
  node: {
    kind: "object",
    properties: {
      name: { schema: { kind: "string", minLength: 1 } },
      age: { schema: { kind: "number", integer: true, min: 0 } }
    }
  }
};

const userV2Compat = {
  id: "user",
  version: "2.0.0",
  node: {
    kind: "object",
    properties: {
      name: { schema: { kind: "string", minLength: 1 } },
      age: { schema: { kind: "number", integer: true, min: 0 } },
      role: { schema: { kind: "string" }, optional: true }
    }
  }
};

const userV3Breaking = {
  id: "user",
  version: "3.0.0",
  node: {
    kind: "object",
    properties: {
      name: { schema: { kind: "string", minLength: 1 } },
      email: { schema: { kind: "string" } }
    }
  }
};

await test("Validator: objects, unknownFields, anti-proto & cycles", async () => {
  assert.equal(validateSchema(userV1, { name: "Ada", age: 30 }).ok, true);
  assert.equal(validateSchema(userV1, { name: "Ada", age: 30, extra: true }).ok, false);
  const stripped = validateSchema(userV1, { name: "Ada", age: 30, extra: true }, { unknownFields: "strip" });
  assert.equal(stripped.ok, true);
  assert.deepEqual(stripped.value, { name: "Ada", age: 30 });

  const poison = JSON.parse('{"name":"Ada","age":30,"__proto__":{"x":1}}');
  const protoRes = validateSchema(userV1, poison);
  assert.equal(protoRes.ok, false);
  assert.ok(protoRes.error.issues.some((i) => i.code === "UNSAFE_KEY"));
});

await test("Serializer: canonical round-trip & version mismatch rejection", async () => {
  const clock = new FixedClock(1_000_000);
  const raw = serializeContract(userV1, { age: 25, name: "Lin" }, clock);
  assert.equal(raw.ok, true);
  const parsed = deserializeContract(userV1, raw.value);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value.payload, { name: "Lin", age: 25 });

  const mismatch = deserializeContract(userV2Compat, raw.value);
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error.code, "SCHEMA_INCOMPATIBLE");
});

await test("Evolution: compatibility classification & chained BFS migrations", async () => {
  assert.equal(checkSchemaCompatibility(userV1, userV2Compat), "BACKWARD");
  assert.equal(checkSchemaCompatibility(userV1, userV3Breaking), "BREAKING");

  const reg = new SchemaRegistry();
  reg.register(userV1);
  reg.register(userV2Compat);
  reg.register(userV3Breaking);
  reg.registerMigration({
    schemaId: "user",
    fromVersion: "1.0.0",
    toVersion: "2.0.0",
    compatibility: "BACKWARD",
    migrate: (u) => ok({ ...u, role: "member" })
  });
  reg.registerMigration({
    schemaId: "user",
    fromVersion: "2.0.0",
    toVersion: "3.0.0",
    compatibility: "BREAKING",
    migrate: (u) => ok({ name: u.name, email: `${u.name.toLowerCase()}@example.com` })
  });

  const evolved = reg.evolve("user", "1.0.0", "3.0.0", { name: "Ada", age: 30 });
  assert.equal(evolved.ok, true);
  assert.deepEqual(evolved.value, { name: "Ada", email: "ada@example.com" });
});

console.log(`\nSchema Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
