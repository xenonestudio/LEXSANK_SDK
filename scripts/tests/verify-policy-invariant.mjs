// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { canonicalJson, compareLex } from "../../packages/level-0/core-canonical/dist/index.js";
import { hashBounded } from "../../packages/level-0/core-crypto/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { InvariantPolicyEngine, TrustAnchorStore } from "../../packages/level-1/core-policy-invariant/dist/index.js";

const clock = new ManualClock(1_700_000_000_000);
const ctx = { tenantId: "t1", correlationId: "c1" };
const anchors = new TrustAnchorStore();
anchors.register({
  keyId: "ta-1",
  keyVersion: 1,
  algorithm: "HMAC-SHA256",
  notBeforeMs: 0,
  expiresAtMs: clock.nowMs() + 100_000,
  revoked: false
});

const engine = new InvariantPolicyEngine({
  anchors,
  clock,
  verifier: (_a, _d, sig) => sig === "valid-sig"
});

// Before bundle loaded -> fail-closed deny
const noBundle = await engine.evaluate({ subjectId: "u1", roles: ["admin"], action: "device:write", resource: "net/r1", attributes: {} }, ctx);
assert.equal(noBundle.ok && noBundle.value.effect === "deny" && noBundle.value.reasonCode === "TRUST_ANCHOR_MISSING", true);

const rules = [
  { id: "allow-admin", effect: "allow", priority: 5, rolePattern: "admin", actionPattern: "device:*", resourcePattern: "net/**", invariant: false, obligations: ["LOG"] },
  { id: "inv-no-delete-mgmt", effect: "deny", priority: 100, actionPattern: "device:delete_mgmt", resourcePattern: "net/**", invariant: true }
];
const sorted = [...rules].sort((a, b) => (a.priority !== b.priority ? b.priority - a.priority : compareLex(a.id, b.id)));
const digest = (await hashBounded(canonicalJson(sorted), "SHA-256", "hex")).value;

const bundle = {
  bundleId: "b1",
  version: "1.0.0",
  issuerId: "issuer-1",
  keyId: "ta-1",
  issuedAtMs: clock.nowMs() - 1000,
  expiresAtMs: clock.nowMs() + 50_000,
  nonce: "n1",
  payloadDigestHex: digest,
  signatureHex: "valid-sig",
  policies: rules
};

assert.equal((await engine.verifyAndLoad(bundle, ctx)).ok, true);
// Replay rejected
assert.equal((await engine.verifyAndLoad(bundle, ctx)).error.code, "REPLAY_DETECTED");

const allowRes = await engine.evaluate({ subjectId: "u1", roles: ["admin"], action: "device:write", resource: "net/r1", attributes: {} }, ctx);
assert.equal(allowRes.ok && allowRes.value.effect === "allow" && allowRes.value.obligations[0] === "LOG", true);

// Hard invariant blocks even admin
const invRes = await engine.evaluate({ subjectId: "u1", roles: ["admin"], action: "device:delete_mgmt", resource: "net/r1", attributes: {} }, ctx);
assert.equal(invRes.ok && invRes.value.effect === "deny" && invRes.value.reasonCode === "INVARIANT_VIOLATION", true);

console.log("Policy Invariant Suite: 1 passed, 0 failed");
