// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { ControlPlaneEngine, ControlPlaneError } from "../../packages/level-1/core-control-plane/dist/index.js";

const clock = new ManualClock(1_700_000_000_000);
const ctx = { tenantId: "t1", correlationId: "c1" };
let reachable = true;
let rolledBack = false;
const audits = [];

const currentSnap = {
  envelopeId: "env-1",
  tenantId: "t1",
  deviceId: "mk-1",
  revision: 1,
  etag: "abcd1234",
  createdAtHlc: clock.nowIso(),
  digestSha256Hex: "0".repeat(64),
  sections: []
};

const engine = new ControlPlaneEngine({
  clock,
  verifySignature: (intent) => intent.signatureHex === "good-sig",
  device: {
    async readConfigSnapshot() { return ok(currentSnap); },
    async verifyReachability() { return reachable ? ok({ ok: true, latencyMs: 2 }) : err(new ControlPlaneError("DEVICE_UNREACHABLE", "lost", 503)); },
    async applyPlan() { return ok({ newEtag: "efgh5678", appliedStepIds: ["s1"] }); },
    async rollbackToSnapshot() { rolledBack = true; return ok({ restoredEtag: "abcd1234" }); }
  },
  snapshots: { async saveSnapshot() { return ok("snap-1"); } },
  audit: { async record(r) { audits.push(r); return ok(undefined); } }
});

const baseIntent = {
  intentId: "i1",
  idempotencyKey: "k1",
  tenantId: "t1",
  actorId: "admin",
  target: { tenantId: "t1", deviceId: "mk-1", vendor: "mikrotik", platform: "routeros_v7", firmwareVersion: "7.15", capabilities: ["vlan", "management_access"] },
  expectedEtag: "abcd1234",
  fencingToken: 1,
  operation: "create",
  kind: "vlan",
  resourceKey: "vlan-10",
  desiredPayload: { vlanId: 10 },
  dryRun: false,
  expiresAtMs: clock.nowMs() + 10_000,
  signatureHex: "good-sig",
  reason: "add vlan"
};

// Guardrails: invalid VLAN & lockout blocked
assert.equal((await engine.executeMutation({ ...baseIntent, desiredPayload: { vlanId: 5000 } }, ctx)).error.code, "VENDOR_GUARDRAIL_VIOLATION");
assert.equal((await engine.executeMutation({ ...baseIntent, kind: "management_access", operation: "delete" }, ctx)).error.code, "LOCKOUT_RISK_DETECTED");

// Applied OK
const okRes = await engine.executeMutation(baseIntent, ctx);
assert.equal(okRes.ok && okRes.value.status === "applied", true);

// Non-monotonic fencing rejected
assert.equal((await engine.executeMutation({ ...baseIntent, intentId: "i2" }, ctx)).error.code, "IDEMPOTENCY_CONFLICT");

// Auto-rollback when post-mutation reachability fails
reachable = false;
const rbRes = await engine.executeMutation({ ...baseIntent, intentId: "i3", fencingToken: 2 }, ctx);
assert.equal(rbRes.ok && rbRes.value.status === "rolled_back" && rolledBack === true, true);
assert.equal(audits.length, 2);

console.log("Control Plane Suite: 1 passed, 0 failed");
