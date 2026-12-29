// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { OtlpHttpTransportAdapter } from "../../packages/adapters/telemetry-otlp-http/dist/index.js";

// Rejects cleartext non-localhost endpoint
assert.throws(
  () => new OtlpHttpTransportAdapter({ endpointUrl: "http://collector.example.test/v1/traces" }),
  /https:\/\//
);

const clock = new ManualClock(1000);
let seenBody = "";
let mode = "ok";
const adapter = new OtlpHttpTransportAdapter({
  endpointUrl: "https://collector.example.test/v1/traces",
  clock,
  pacingPolicy: { minIntervalMs: 50, maxConcurrentPerHost: 2, banCooldownMs: 2000 },
  fetchImpl: async (_url, init) => {
    seenBody = init.body;
    if (mode === "429") {
      return { ok: false, status: 429, headers: { get: (h) => (h.toLowerCase() === "retry-after" ? "3" : null) } };
    }
    return { ok: true, status: 200 };
  }
});

const ctx = { tenantId: "t1", correlationId: "c1" };
const payload = { resourceSpans: [{ secret: "my-secret-val", name: "op" }], resourceMetrics: [], resourceLogs: [] };

const r1 = await adapter.send(payload, ctx);
assert.equal(r1.ok && r1.statusCode === 200, true);
assert.equal(seenBody.includes("my-secret-val"), false);

// Immediate second call hit by minIntervalMs pacing
const rPaced = await adapter.send(payload, ctx);
assert.equal(rPaced.ok === false && rPaced.statusCode === 429, true);

// 429 triggers cooldown with Retry-After
clock.advanceBy(100);
mode = "429";
const r429 = await adapter.send(payload, ctx);
assert.equal(r429.ok === false && r429.statusCode === 429 && r429.retryAfterMs === 3000, true);

// Blocked during cooldown
clock.advanceBy(500);
mode = "ok";
assert.equal((await adapter.send(payload, ctx)).statusCode, 429);

// Recovers after cooldown
clock.advanceBy(3000);
assert.equal((await adapter.send(payload, ctx)).ok, true);

console.log("Adapter Telemetry OTLP HTTP Suite: 1 passed, 0 failed");
