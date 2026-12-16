// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { generateEd25519KeyPair } from "../../packages/level-0/core-crypto/dist/index.js";
import { SECURITY_LEVEL } from "../../packages/level-0/core-kernel/dist/index.js";
import { MlsCompartmentRegistry, MlsPolicyEngine } from "../../packages/level-1/core-rbac/dist/index.js";
import { AdaptiveTrustEvaluator, HardwareAuthService } from "../../packages/level-1/core-auth/dist/index.js";
import { AuditDualSigner, ImmutableAuditLedger } from "../../packages/level-1/core-audit/dist/index.js";
import {
  BftQuorumEngine,
  DdilOutboxQueue,
  HybridLogicalClock
} from "../../packages/level-1/core-p2p/dist/index.js";
import { TrafficShaper } from "../../packages/level-1/core-transport/dist/index.js";
import {
  createNodeHardwareSignatureVerifier,
  createNodePqcKemProvider,
  createNodePqcSignatureProvider
} from "../../packages/adapters/pqc-node/dist/index.js";
import {
  createAdaptiveCustodyProvider,
  detectHostingProfile
} from "../../packages/adapters/custody-adaptive/dist/index.js";

function p95(samples) {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return Number(sorted[idx].toFixed(3));
}

if (typeof global.gc === "function") global.gc();
const memStart = process.memoryUsage();
const totalStart = performance.now();

const ctxBase = {
  tenantId: "tenant-load-01",
  correlationId: "corr-load-001",
  actorId: "actor-load"
};

/* ============================================================================
 * PHASE 1: Burst High-Throughput (MLS + TrafficShaper + DDIL Outbox)
 * ============================================================================ */
const p1Start = performance.now();
const mlsRegistry = new MlsCompartmentRegistry(256);
const mls = new MlsPolicyEngine();
const subLabel = mlsRegistry.compileLabel({ level: SECURITY_LEVEL.SECRET, compartments: ["pii", "ops", "t1"] });
const docLabel = mlsRegistry.compileLabel({ level: SECURITY_LEVEL.CONFIDENTIAL, compartments: ["pii", "t1"] });
const lowSink = mlsRegistry.compileLabel({ level: SECURITY_LEVEL.INTERNAL, compartments: ["t1"] });

let mlsAllowed = 0;
let mlsBlockedWriteDown = 0;
for (let i = 0; i < 50_000; i++) {
  if (mls.canRead(subLabel, docLabel)) mlsAllowed += 1;
  if (!mls.canWrite(subLabel, lowSink)) mlsBlockedWriteDown += 1;
}
assert.equal(mlsAllowed, 50_000);
assert.equal(mlsBlockedWriteDown, 50_000);

const stdShaper = new TrafficShaper({ profile: "standard" });
const padShaper = new TrafficShaper({ profile: "padded", fixedFrameBytes: 256 });
const constShaper = new TrafficShaper({ profile: "constant-rate", fixedFrameBytes: 256 });
const payload = new Uint8Array(64).fill(0xab);

for (let i = 0; i < 5_000; i++) {
  const s = stdShaper.shapePayload(payload);
  assert.equal(s.ok && s.value === payload, true);

  const p = padShaper.shapePayload(payload);
  assert.equal(p.ok && p.value.byteLength === 256, true);
  if (p.ok) {
    const u = padShaper.unshapePayload(p.value);
    assert.equal(u.ok && u.value?.byteLength === 64, true);
  }

  if (i % 10 === 0) {
    const chaff = constShaper.createChaffFrame();
    const dec = constShaper.unshapePayload(chaff);
    assert.equal(dec.ok && dec.value === null, true);
  }
}

const hlc = new HybridLogicalClock("load-node-1");
const outbox = new DdilOutboxQueue({ maxEntries: 512 });
let ddilDrained = 0;
for (let i = 0; i < 2_000; i++) {
  outbox.enqueue({
    id: `ddil-${i}`,
    priority: i % 10,
    byteSize: 64 + (i % 128),
    ttlMs: 30_000,
    hlc: hlc.tick(),
    payload: new Uint8Array(8)
  });
  if (i % 20 === 0) {
    const batch = outbox.drainBatch(512);
    ddilDrained += outbox.ack(batch.map((b) => b.id));
  }
}
const p1Ms = Number((performance.now() - p1Start).toFixed(2));

/* ============================================================================
 * PHASE 2: Concurrent Crypto, Hardware Auth + CARTA, PQC Audit & BFT Quorum
 * ============================================================================ */
const p2Start = performance.now();

// 2A. Adaptive Custody + PQC KEM + PQC Audit Ledger
const custodyRes = await createAdaptiveCustodyProvider({ zeroizeCallerSecrets: true });
assert.equal(custodyRes.ok, true);
const custody = custodyRes.value;
const custodyCaps = await custody.getCapabilities();
assert.equal(custodyCaps.ok, true);

const masterSecret = crypto.randomBytes(32);
assert.equal((await custody.registerManagedSecret("root-k1", 1, masterSecret, ctxBase)).ok, true);
assert.equal(masterSecret.every((b) => b === 0), true); // caller secret zeroized

const kem = createNodePqcKemProvider();
const pqcSig = createNodePqcSignatureProvider();
const kemPair = await kem.generateKeyPair();
const sigPair = await pqcSig.generateKeyPair();
assert.equal(kemPair.ok && sigPair.ok, true);

const kemLatencies = [];
for (let i = 0; i < 150; i++) {
  const t0 = performance.now();
  const enc = await kem.encapsulate(kemPair.value.publicKeyClassical, kemPair.value.publicKeyPqc);
  assert.equal(enc.ok, true);
  const dec = await kem.decapsulate(kemPair.value, enc.value.ciphertextClassical, enc.value.ciphertextPqc);
  assert.equal(dec.ok, true);
  assert.equal(Buffer.compare(enc.value.sharedSecret32, dec.value), 0);
  kemLatencies.push(performance.now() - t0);
}

// Hybrid PQC ImmutableAuditLedger with declassified MLS payload (HMAC + Ed25519 + ML-DSA-65)
const edAuditPair = await generateEd25519KeyPair();
assert.equal(edAuditPair.ok, true);
const signer = new AuditDualSigner({
  hmacKey: { keyId: "audit-hmac", version: 1, secret: new Uint8Array(32).fill(7) },
  ed25519: { keyId: "audit-ed", version: 1, keyPair: edAuditPair.value },
  pqc: { keyId: "audit-mldsa", version: 1, provider: pqcSig, keyPair: sigPair.value }
});
const ledger = new ImmutableAuditLedger(signer);

for (let i = 0; i < 50; i++) {
  const dec = mls.declassify(
    { secret: `top-secret-${i}`, action: "ROTATE_KEY" },
    subLabel,
    lowSink,
    (d) => ({ secret: "[REDACTED]", action: d.action }),
    { ...ctxBase, clearance: subLabel }
  );
  assert.equal(dec.ok, true);
  const app = await ledger.append(
    {
      action: dec.value.payload.action,
      payload: { resource: "vault/root-k1", auditTag: dec.value.auditTag, hosting: detectHostingProfile() }
    },
    ctxBase
  );
  assert.equal(app.ok && app.value.signatures.length === 3, true);
}
const chainValid = await ledger.verifyChain(ctxBase);
assert.equal(chainValid.valid === true && chainValid.verifiedCount === 50, true);

// 2B. CARTA AdaptiveTrustEvaluator + Optional Hardware Auth (Passkey ES256 & YubiKey EdDSA)
const trustEngine = new AdaptiveTrustEvaluator();
const hwVerifier = createNodeHardwareSignatureVerifier(256);
const hwAuth = new HardwareAuthService(hwVerifier, { challengeTtlMs: 60_000 });

const esPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const edPair = crypto.generateKeyPairSync("ed25519");
assert.equal(
  hwAuth.registerCredential(
    {
      credentialId: "passkey-load",
      userId: "user-load",
      factor: "passkey",
      algorithm: "ES256",
      publicKeySpkiBase64: esPair.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      signCount: 0,
      requireUserVerification: true
    },
    ctxBase
  ).ok,
  true
);
assert.equal(
  hwAuth.registerCredential(
    {
      credentialId: "yubikey-load",
      userId: "user-load",
      factor: "yubikey",
      algorithm: "EdDSA",
      publicKeySpkiBase64: edPair.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      signCount: 0
    },
    ctxBase
  ).ok,
  true
);

// CARTA medium risk triggers step_up -> optional user with registered credential must do hardware auth
const trustRes = trustEngine.evaluateTrustScore(
  { sessionId: "sess-1", deviceFingerprintShift: true, ipSubnetDrift: true },
  ctxBase
);
assert.equal(trustRes.ok && trustRes.value.decision === "step_up", true);
assert.equal(hwAuth.shouldRequireHardwareAuth("user-load", trustRes.value.decision), true);

const hwLatencies = [];
for (let i = 1; i <= 300; i++) {
  const isPasskey = i % 2 === 1;
  const ch = hwAuth.issueChallenge("user-load", "app.lexsank.xyz", ctxBase);
  assert.equal(ch.ok, true);
  const signedData = Buffer.from(`app.lexsank.xyz:${ch.value.challengeBase64Url}:${i}`, "utf8");
  const sig = isPasskey
    ? crypto.sign("sha256", signedData, esPair.privateKey)
    : crypto.sign(null, signedData, edPair.privateKey);
  const t0 = performance.now();
  const ver = await hwAuth.verifyAssertion(
    {
      challengeId: ch.value.challengeId,
      credentialId: isPasskey ? "passkey-load" : "yubikey-load",
      rpId: "app.lexsank.xyz",
      flags: isPasskey ? 0x01 | 0x04 : 0x01,
      signCount: i,
      signedData,
      signature: sig
    },
    ctxBase
  );
  hwLatencies.push(performance.now() - t0);
  assert.equal(ver.ok, true);
}

// 2C. Selective BFT Quorum under 50 rounds + Byzantine equivocation + cross-tenant injection
const bftKeys = new Map([
  ["v1", { keyId: "v1", version: 1, secret: new Uint8Array(32).fill(11) }],
  ["v2", { keyId: "v2", version: 1, secret: new Uint8Array(32).fill(22) }],
  ["v3", { keyId: "v3", version: 1, secret: new Uint8Array(32).fill(33) }],
  ["v4", { keyId: "v4", version: 1, secret: new Uint8Array(32).fill(44) }]
]);
const bft = new BftQuorumEngine(["v1", "v2", "v3", "v4"], (id) => bftKeys.get(id), { maxRounds: 32 });

let bftCommitted = 0;
let crossTenantBlocked = 0;
for (let seq = 1; seq <= 50; seq++) {
  const prop = {
    tenantId: ctxBase.tenantId,
    view: 1,
    sequence: seq,
    proposalHash: `hash-seq-${seq}`,
    actionType: "CONFIG_LOCK"
  };

  // Cross-tenant injection attempt must fail
  const badProp = { ...prop, tenantId: "tenant-evil" };
  const badVote = await bft.signVote("v1", badProp, ctxBase);
  if (badVote.ok) {
    const res = await bft.submitVote(badVote.value, ctxBase);
    if (!res.ok && res.error.code === "TENANT_MISMATCH") crossTenantBlocked += 1;
  }

  // Honest 3-of-4 quorum commits
  for (const vid of ["v1", "v2", "v3"]) {
    const v = await bft.signVote(vid, prop, ctxBase);
    assert.equal(v.ok, true);
    const r = await bft.submitVote(v.value, ctxBase);
    assert.equal(r.ok, true);
    if (r.ok && r.value.committed) bftCommitted += 1;
  }
}
assert.equal(bftCommitted, 50);
assert.equal(crossTenantBlocked, 50);

const p2Ms = Number((performance.now() - p2Start).toFixed(2));

/* ============================================================================
 * PHASE 3: Chaos / Malformed / Memory Hygiene
 * ============================================================================ */
const p3Start = performance.now();
let chaosBlocked = 0;

// 3A. Malformed padded frames
for (let i = 0; i < 1_000; i++) {
  const junk = crypto.randomBytes(1 + (i % 64));
  const res = padShaper.unshapePayload(junk);
  if (!res.ok || res.value === null) chaosBlocked += 1;
}

// 3B. Unbound challenge signature attack
const chAttack = hwAuth.issueChallenge("user-load", "app.lexsank.xyz", ctxBase);
assert.equal(chAttack.ok, true);
const fakeData = Buffer.from("app.lexsank.xyz:not-the-challenge:999", "utf8");
const fakeSig = crypto.sign(null, fakeData, edPair.privateKey);
const attackRes = await hwAuth.verifyAssertion(
  {
    challengeId: chAttack.value.challengeId,
    credentialId: "yubikey-load",
    rpId: "app.lexsank.xyz",
    flags: 0x01,
    signCount: 999,
    signedData: fakeData,
    signature: fakeSig
  },
  ctxBase
);
assert.equal(attackRes.ok, false);
chaosBlocked += 1;

// 3C. Zeroize custody vault at end
assert.equal((await custody.zeroizeAll()).ok, true);
const p3Ms = Number((performance.now() - p3Start).toFixed(2));

if (typeof global.gc === "function") global.gc();
const memEnd = process.memoryUsage();
const totalMs = Number((performance.now() - totalStart).toFixed(2));

const report = {
  status: "PASS",
  totalMs,
  phases: {
    burstHighThroughputMs: p1Ms,
    cryptoAuthBftMs: p2Ms,
    chaosAndHygieneMs: p3Ms
  },
  metrics: {
    mlsChecks: 100_000,
    trafficShaperCycles: 5_000,
    ddilDrained,
    pqcKemHandshakes: 150,
    pqcKemP95Ms: p95(kemLatencies),
    pqcAuditEntriesVerified: 50,
    hwAuthAssertions: 300,
    hwAuthP95Ms: p95(hwLatencies),
    bftRoundsCommitted: bftCommitted,
    crossTenantBlocked,
    chaosBlocked,
    custodyTier: custodyCaps.value.tier,
    heapDeltaMb: Number(((memEnd.heapUsed - memStart.heapUsed) / (1024 * 1024)).toFixed(2)),
    rssMb: Number((memEnd.rss / (1024 * 1024)).toFixed(2))
  }
};

const reportDir = path.join(process.cwd(), ".antigravity", "test_reports");
fs.mkdirSync(reportDir, { recursive: true });
fs.writeFileSync(path.join(reportDir, "last_run.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

console.log(`Dynamic Load & Compatibility Suite: PASS | ${JSON.stringify(report.metrics)}`);
