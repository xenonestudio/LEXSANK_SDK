// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { generateEd25519KeyPair } from "@lexsank/core-crypto";
import { ManualClock } from "@lexsank/core-time";
import { AesGcmCredentialVault } from "@lexsank/core-auth";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";
import {
  createNodePqcKemProvider,
  createNodePqcSignatureProvider,
  SoftwareHsmCustodyAdapter
} from "@lexsank/adapter-pqc-node";

const results = [];
const metrics = {};

async function test(name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Number((performance.now() - t0).toFixed(2)) });
  } catch (e) {
    results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const ctx = { tenantId: "t-pqc", correlationId: "c-pqc-1", actorId: "node-1" };

await test("PQC Handshake: X25519 + ML-KEM-768 -> HKDF 32B -> AES-256-GCM fast hot-path", async () => {
  const kem = createNodePqcKemProvider();
  const aliceKp = await kem.generateKeyPair();
  assert.equal(aliceKp.ok, true);
  if (!aliceKp.ok) return;

  // Bob encapsulates to Alice's hybrid public keys
  const encRes = await kem.encapsulate(aliceKp.value.publicKeyClassical, aliceKp.value.publicKeyPqc);
  assert.equal(encRes.ok, true);
  if (!encRes.ok) return;

  // Alice decapsulates and derives exact same 32-byte session key
  const decRes = await kem.decapsulate(
    aliceKp.value,
    encRes.value.ciphertextClassical,
    encRes.value.ciphertextPqc
  );
  assert.equal(decRes.ok, true);
  if (!decRes.ok) return;
  assert.deepEqual(encRes.value.sharedSecret32, decRes.value);

  // Tampering 1 byte of ML-KEM ciphertext must NOT derive same key (implicit rejection / error)
  const tamperedCt = new Uint8Array(encRes.value.ciphertextPqc);
  tamperedCt[0] ^= 0xff;
  const badDec = await kem.decapsulate(aliceKp.value, encRes.value.ciphertextClassical, tamperedCt);
  if (badDec.ok) {
    assert.notDeepEqual(badDec.value, encRes.value.sharedSecret32);
  }

  // Use derived 32B PQC session key in fast AES-256-GCM hot-path
  const vault = new AesGcmCredentialVault();
  const sealed = await vault.encrypt("pqc-sess-1", decRes.value, "classified-payload", ctx);
  assert.equal(sealed.ok, true);
  if (sealed.ok) {
    const opened = await vault.decrypt(encRes.value.sharedSecret32, sealed.value, ctx);
    assert.equal(opened.ok && opened.value === "classified-payload", true);
  }
});

await test("PQC Signatures: Ed25519 + ML-DSA-65 + ImmutableAuditLedger anti-downgrade", async () => {
  const sigProv = createNodePqcSignatureProvider();
  const pqcKp = await sigProv.generateKeyPair();
  const edKp = await generateEd25519KeyPair();
  assert.equal(pqcKp.ok && edKp.ok, true);
  if (!pqcKp.ok || !edKp.ok) return;

  const hmacKey = { keyId: "pqc-hm", version: 1, secret: new TextEncoder().encode("pqc-hmac-secret-32bytes!!!!!!!!!") };
  const signer = new AuditDualSigner({
    hmacKey,
    ed25519: { keyId: "ed-1", version: 1, keyPair: edKp.value },
    pqc: { keyId: "mldsa-1", version: 1, provider: sigProv, keyPair: pqcKp.value }
  });

  const ledger = new ImmutableAuditLedger(signer, { clock: new ManualClock(1_700_000_000_000) });
  const app = await ledger.append({ action: "pqc:sealed", payload: { amount: "100000" } }, ctx);
  assert.equal(app.ok && app.value.signatures.length === 3, true); // HMAC + Ed25519 + ML-DSA-65

  const ver = await ledger.verifyChain(ctx);
  assert.equal(ver.valid === true && ver.verifiedCount === 1, true);

  // Downgrade attack: strip ML-DSA-65 signature leaving HMAC + Ed25519 -> MUST FAIL
  const stripped = ledger.getEntries().map((e) => ({
    ...e,
    signatures: e.signatures.filter((s) => s.algorithm !== "ML-DSA-65")
  }));
  const stripRep = await ledger.verifyChain(ctx, undefined, stripped);
  assert.equal(stripRep.valid === false && stripRep.reason === "SIGNATURE_VERIFICATION_FAILED", true);
});

await test("KeyCustodyProvider (SoftwareHsmCustodyAdapter) sign, verify & key rotation", async () => {
  const hsm = new SoftwareHsmCustodyAdapter();
  hsm.registerSecret("master", 1, new TextEncoder().encode("hsm-secret-v1-32bytes-entropy!!!"));
  hsm.registerSecret("master", 2, new TextEncoder().encode("hsm-secret-v2-32bytes-entropy!!!"));

  const sig = await hsm.signWithManagedKey("master", 1, "audit-payload", ctx);
  assert.equal(sig.ok, true);
  if (!sig.ok) return;
  assert.equal((await hsm.verifyWithManagedKey("master", 1, "audit-payload", sig.value, ctx)).value, true);

  hsm.rotateKey("master", 1);
  assert.equal((await hsm.signWithManagedKey("master", 1, "audit-payload", ctx)).ok, false);
  assert.equal((await hsm.signWithManagedKey("master", 2, "audit-payload", ctx)).ok, true);
});

await test("PQC Throughput Benchmark (ML-KEM-768 handshakes + cached ML-DSA-65)", async () => {
  const kem = createNodePqcKemProvider();
  const kp = await kem.generateKeyPair();
  assert.equal(kp.ok, true);
  if (!kp.ok) return;

  const tKem = performance.now();
  for (let i = 0; i < 100; i++) {
    const e = await kem.encapsulate(kp.value.publicKeyClassical, kp.value.publicKeyPqc);
    assert.equal(e.ok, true);
    if (e.ok) {
      const d = await kem.decapsulate(kp.value, e.value.ciphertextClassical, e.value.ciphertextPqc);
      assert.equal(d.ok, true);
    }
  }
  const kemMs = performance.now() - tKem;
  metrics.kem100HandshakesMs = Number(kemMs.toFixed(2));
  metrics.kemHandshakesPerSec = Math.round((100 / kemMs) * 1000);

  const sigProv = createNodePqcSignatureProvider();
  const skp = await sigProv.generateKeyPair();
  assert.equal(skp.ok, true);
  if (!skp.ok) return;

  const tSig = performance.now();
  for (let i = 0; i < 100; i++) {
    const s = await sigProv.sign(skp.value.privateKeyClassical, skp.value.privateKeyPqc, `msg-${i}`, ctx);
    assert.equal(s.ok, true);
    if (s.ok) {
      const v = await sigProv.verify(skp.value.publicKeyClassical, skp.value.publicKeyPqc, `msg-${i}`, s.value, ctx);
      assert.equal(v.ok && v.value === true, true);
    }
  }
  const sigMs = performance.now() - tSig;
  metrics.mldsa100SignVerifyMs = Number(sigMs.toFixed(2));
  metrics.mldsaOpsPerSec = Math.round((100 / sigMs) * 1000);
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = { timestamp: new Date().toISOString(), total: results.length, passed, failedCount: failed.length, metrics, results };

const reportPath = path.resolve(".antigravity/test_reports/pqc_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`PQC Tests: ${passed}/${results.length} passed | metrics=${JSON.stringify(metrics)}`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
