// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { StandardHealthRouter } from "../../packages/adapters/http-health/dist/index.js";

const clock = new ManualClock(10_000);
const router = new StandardHealthRouter({
  version: "0.3.1",
  environment: "test",
  clock,
  isAuthorized: (h) => h["x-admin"] === "ok",
  checkDependencies: async () => [{ name: "db", status: "ok", latencyMs: 1 }],
  getTelemetry: () => ({ token: "secret-123", requests: 42 })
});

clock.advanceBy(5_000);
const pub = await router.handle("/api/v1/health");
assert.equal(pub.statusCode, 200);
assert.equal(pub.headers["Cache-Control"], "no-store, private");
assert.deepEqual(JSON.parse(pub.body), { ok: true, uptime_sec: 5 });

const denied = await router.handle("/api/v1/telemetry");
assert.equal(denied.statusCode, 403);

const priv = await router.handle("/api/v1/telemetry", { "x-admin": "ok" });
assert.equal(priv.statusCode, 200);
assert.equal(priv.body.includes("secret-123"), false);
assert.equal(JSON.parse(priv.body).data.requests, 42);

const fullHealth = await router.handle("/api/v1/health", { "x-admin": "ok" });
assert.equal(JSON.parse(fullHealth.body).status, "ok");

console.log("Adapter HTTP Health Suite: 1 passed, 0 failed");
