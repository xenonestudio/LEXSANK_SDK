// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { SignatureEngine } from "../../packages/level-1/core-signatures/dist/index.js";

const clock = new ManualClock(1_700_000_000_000);
const ctx = { tenantId: "t1", correlationId: "c1" };
const seenNonces = new Set();

const keyRef = {
  keyId: "sig-k1",
  keyVersion: 1,
  algorithm: "ED25519",
  purpose: "EVENT_ENVELOPE",
  tenantId: "t1"
};

let keyStatus = "ACTIVE";
const engine = new SignatureEngine({
  clock,
  allowedAlgorithms: ["ED25519", "HYBRID-ED25519-ML-DSA-65"],
  signer: {
    supportedAlgorithms: ["ED25519"],
    async sign(_ref, bytes) {
      return ok(new Uint8Array([bytes.byteLength & 0xff, 0xaa, 0xbb]));
    }
  },
  verifier: {
    supportedAlgorithms: ["ED25519"],
    async verify(_ref, bytes, sig) {
      return ok(sig.byteLength === 3 && sig[0] === (bytes.byteLength & 0xff) && sig[1] === 0xaa && sig[2] === 0xbb);
    }
  },
  keyMetadata: {
    async getKeyMetadata() {
      return ok({
        keyRef,
        status: keyStatus,
        notBeforeMs: 0,
        allowedPurposes: ["EVENT_ENVELOPE"]
      });
    }
  },
  nonceStore: {
    async consumeIfUnused(domain, nonce) {
      const k = `${domain}:${nonce}`;
      if (seenNonces.has(k)) return ok(false);
      seenNonces.add(k);
      return ok(true);
    }
  }
});

const env = await engine.signEnvelope({
  keyRef,
  domainSeparator: "lexsank.events.v1",
  purpose: "EVENT_ENVELOPE",
  payload: { action: "deploy", target: "edge-1" },
  ttlMs: 30_000,
  ctx
});
assert.equal(env.ok, true);

// First verify passes
assert.equal((await engine.verifyEnvelope(env.value, ctx)).ok, true);
// Replay rejected
assert.equal((await engine.verifyEnvelope(env.value, ctx)).error.code, "REPLAY_DETECTED");

// Tampered payload rejected
const tampered = { ...env.value, payload: { action: "destroy", target: "edge-1" } };
assert.equal((await engine.verifyEnvelope(tampered, ctx)).error.code, "SIGNATURE_INVALID");

// Revoked key rejected
keyStatus = "REVOKED";
const env2 = await engine.signEnvelope({ keyRef, domainSeparator: "lexsank.events.v1", purpose: "EVENT_ENVELOPE", payload: { ok: true }, ctx });
assert.equal((await engine.verifyEnvelope(env2.value, ctx)).error.code, "KEY_REVOKED");

console.log("Signatures Suite: 1 passed, 0 failed");
