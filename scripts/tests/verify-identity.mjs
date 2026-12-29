// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  buildDidDocument,
  ChallengeRegistry,
  computeDidDocumentHash,
  SessionManager,
  validateDid,
  verifyAttestationWithChallenge,
  verifyVerifiableCredential
} from "../../packages/level-1/core-identity/dist/index.js";

const clock = new ManualClock(1_700_000_000_000);
const ctx = { tenantId: "t1", correlationId: "c1" };
const did = "did:lexsank:t1:node-01";
const issuerDid = "did:lexsank:t1:issuer";

assert.equal(validateDid(did).ok, true);
assert.equal(validateDid("bad:did").error.code, "DID_INVALID_FORMAT");

const identity = {
  did: issuerDid,
  tenantId: "t1",
  nodeId: "issuer",
  trustLevel: "hardware-backed",
  activeKeys: [{ keyId: "k1", algorithm: "ed25519", publicKeyBytes: new Uint8Array([1, 2, 3, 4]), expiresAtMs: clock.nowMs() + 60_000 }]
};

const doc = buildDidDocument(identity, clock);
assert.equal(doc.ok, true);
const hash = await computeDidDocumentHash(doc.value);
assert.equal(hash.ok && hash.value.length === 64, true);

// Challenge anti-replay
const challenges = new ChallengeRegistry(clock);
const ch = challenges.issue(did, 10_000);
assert.equal(ch.ok, true);
const attOk = await verifyAttestationWithChallenge({
  subjectDid: did,
  challengeNonceHex: ch.value.nonceHex,
  report: new Uint8Array([9]),
  challenges,
  attestor: { async verifyReport() { return ok(true); } },
  ctx
});
assert.equal(attOk.ok && attOk.value === true, true);
// Replay rejected
const attReplay = await verifyAttestationWithChallenge({
  subjectDid: did,
  challengeNonceHex: ch.value.nonceHex,
  report: new Uint8Array([9]),
  challenges,
  attestor: { async verifyReport() { return ok(true); } },
  ctx
});
assert.equal(attReplay.error.code, "CHALLENGE_MISMATCH");

// Session lifecycle + rotation
const sm = new SessionManager(clock);
const s1 = sm.issue(did, "t1", "k1", 5_000);
assert.equal(s1.ok && sm.verify(s1.value.sessionId).ok, true);
const s2 = sm.rotate(s1.value.sessionId, "k2", 5_000);
assert.equal(s2.ok, true);
assert.equal(sm.verify(s1.value.sessionId).error.code, "SESSION_REVOKED");
clock.advanceBy(6_000);
assert.equal(sm.verify(s2.value.sessionId).error.code, "SESSION_EXPIRED");

// Verifiable Credential verification
const vcClock = new ManualClock(1_700_000_000_000);
const revokedIds = new Set();
const vcRes = await verifyVerifiableCredential({
  credential: {
    id: "vc-1",
    issuerDid,
    subjectDid: did,
    issuedAtMs: vcClock.nowMs(),
    expiresAtMs: vcClock.nowMs() + 10_000,
    claims: { role: "edge-gateway", token: "secret-123" },
    keyId: "k1",
    signatureBytes: new Uint8Array([7, 7, 7])
  },
  storage: {
    async getIdentity(d) { return ok(d === issuerDid ? identity : null); },
    async saveIdentity() { return ok(undefined); },
    async isRevoked(id) { return ok(revokedIds.has(id)); }
  },
  keyStore: { async verifySignature() { return ok(true); } },
  clock: vcClock,
  ctx
});
assert.equal(vcRes.ok && vcRes.value === true, true);
revokedIds.add("vc-1");
assert.equal(
  (await verifyVerifiableCredential({
    credential: { id: "vc-1", issuerDid, subjectDid: did, issuedAtMs: vcClock.nowMs(), expiresAtMs: vcClock.nowMs() + 10_000, claims: {}, keyId: "k1", signatureBytes: new Uint8Array([7]) },
    storage: { async getIdentity() { return ok(identity); }, async saveIdentity() { return ok(undefined); }, async isRevoked(id) { return ok(revokedIds.has(id)); } },
    keyStore: { async verifySignature() { return ok(true); } },
    clock: vcClock,
    ctx
  })).error.code,
  "CREDENTIAL_REVOKED"
);

console.log("Identity Suite: 1 passed, 0 failed");
