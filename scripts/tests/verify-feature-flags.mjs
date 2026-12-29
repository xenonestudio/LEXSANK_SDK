// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { deterministicBucket, FeatureFlagEngine } from "../../packages/level-1/core-feature-flags/dist/index.js";

const clock = new ManualClock(1000);
const eng = new FeatureFlagEngine(clock);
assert.equal(eng.setFlag({ key: "new-ui", enabled: true, rolloutPct: 50, denyTenants: ["blocked"], allowTenants: ["vip"] }).ok, true);
assert.equal(eng.setFlag({ key: "bad", enabled: true, rolloutPct: 120 }).error.code, "FLAG_INVALID_ROLLOUT");
assert.equal(eng.evaluate("missing", { tenantId: "t1", correlationId: "c1" }).reason, "NOT_FOUND");
assert.equal(eng.evaluate("new-ui", { tenantId: "blocked", correlationId: "c1" }).reason, "DENY_LIST");
assert.equal(eng.evaluate("new-ui", { tenantId: "vip", correlationId: "c1" }).enabled, true);
assert.equal(deterministicBucket("new-ui", "u1"), deterministicBucket("new-ui", "u1"));
assert.equal(eng.setFlag({ key: "temp", enabled: true, expiresAtMs: 1500 }).ok, true);
clock.advanceBy(600);
assert.equal(eng.evaluate("temp", { tenantId: "t1", correlationId: "c1" }).reason, "EXPIRED");
console.log("FeatureFlags Suite: 1 passed, 0 failed");
