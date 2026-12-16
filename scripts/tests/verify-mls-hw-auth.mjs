// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import { SECURITY_LEVEL } from "../../packages/level-0/core-kernel/dist/index.js";
import { MlsCompartmentRegistry, MlsPolicyEngine } from "../../packages/level-1/core-rbac/dist/index.js";
import { HardwareAuthService } from "../../packages/level-1/core-auth/dist/index.js";
import { createNodeHardwareSignatureVerifier } from "../../packages/adapters/pqc-node/dist/index.js";

const ctx = {
  tenantId: "tenant-mls-hw",
  correlationId: "corr-mls-001",
  actorId: "user-admin"
};

let passed = 0;

function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
    })
    .catch((error) => {
      console.error(`FAIL [${name}]:`, error);
      process.exitCode = 1;
    });
}

// 1. MAC / MLS Bell-LaPadula (No Read Up / No Write Down / Compartments / Declassification)
await runTest("MLS read/write/declassify & bitmask throughput", async () => {
  const registry = new MlsCompartmentRegistry();
  const mls = new MlsPolicyEngine();

  const subjectSecretPii = registry.compileLabel({
    level: SECURITY_LEVEL.SECRET,
    compartments: ["pii", "tenant-a"]
  });
  const docConfidentialPii = registry.compileLabel({
    level: SECURITY_LEVEL.CONFIDENTIAL,
    compartments: ["pii"]
  });
  const docTopSecret = registry.compileLabel({
    level: SECURITY_LEVEL.TOP_SECRET,
    compartments: ["pii"]
  });
  const sinkInternalPii = registry.compileLabel({
    level: SECURITY_LEVEL.INTERNAL,
    compartments: ["pii", "tenant-a"]
  });
  const sinkSecretFull = registry.compileLabel({
    level: SECURITY_LEVEL.SECRET,
    compartments: ["pii", "tenant-a", "audit"]
  });

  // No Read Up
  assert.equal(mls.canRead(subjectSecretPii, docConfidentialPii), true);
  assert.equal(mls.canRead(subjectSecretPii, docTopSecret), false);

  // No Write Down
  assert.equal(mls.canWrite(subjectSecretPii, sinkInternalPii), false);
  assert.equal(mls.canWrite(subjectSecretPii, sinkSecretFull), true);

  // Fail-closed when classified object/subject is paired with missing clearance; unclassified object stays readable
  assert.equal(mls.canRead(subjectSecretPii, undefined), true);
  assert.equal(mls.canRead(undefined, docTopSecret), false);
  assert.equal(mls.canWrite(subjectSecretPii, undefined), false);

  // Mixed bitmask-only subset vs non-bitmask superset must fail closed
  assert.equal(mls.canRead({ level: SECURITY_LEVEL.TOP_SECRET, compartments: ["pii"] }, { level: SECURITY_LEVEL.PUBLIC, bitmask: 0b10n }), false);

  // Explicit Trusted Declassifier
  const dec = mls.declassify(
    { ssn: "123-45-6789", count: 42 },
    subjectSecretPii,
    sinkInternalPii,
    (data) => ({ ssn: "[REDACTED]", count: data.count }),
    { ...ctx, clearance: subjectSecretPii }
  );
  assert.equal(dec.ok, true);
  if (dec.ok) {
    assert.deepEqual(dec.value.payload, { ssn: "[REDACTED]", count: 42 });
    assert.equal(dec.value.label.level, SECURITY_LEVEL.INTERNAL);
  }

  // Throughput check: 100k O(1) bitmask MLS checks
  const t0 = performance.now();
  let allowedCount = 0;
  for (let i = 0; i < 100_000; i++) {
    if (mls.canRead(subjectSecretPii, docConfidentialPii)) allowedCount += 1;
  }
  const elapsedMs = performance.now() - t0;
  assert.equal(allowedCount, 100_000);
  assert.ok(elapsedMs < 250, `Expected <250ms for 100k MLS checks, got ${elapsedMs}ms`);
});

// 2. Optional Hardware Auth (User choice: Passkey / TPM / YubiKey or skip)
await runTest("User-optional Passkey (ES256) & YubiKey (EdDSA) with CARTA step-up & anti-clone", async () => {
  const verifier = createNodeHardwareSignatureVerifier(128);
  const hwAuth = new HardwareAuthService(verifier);

  // Default policy is "optional": user can decide not to use hardware auth unless CARTA requires step_up
  assert.equal(hwAuth.getUserPolicy("u-1"), "optional");
  assert.equal(hwAuth.shouldRequireHardwareAuth("u-1", "allow"), false);
  assert.equal(hwAuth.shouldRequireHardwareAuth("u-1", "step_up"), false); // no credentials registered yet

  // Register Passkey (ES256 P-256) & YubiKey (EdDSA Ed25519) for user u-1
  const passkeyPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const passkeySpki = passkeyPair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const yubikeyPair = crypto.generateKeyPairSync("ed25519");
  const yubikeySpki = yubikeyPair.publicKey.export({ format: "der", type: "spki" }).toString("base64");

  assert.equal(
    hwAuth.registerCredential(
      {
        credentialId: "cred-passkey-1",
        userId: "u-1",
        factor: "passkey",
        algorithm: "ES256",
        publicKeySpkiBase64: passkeySpki,
        signCount: 0,
        requireUserVerification: true
      },
      ctx
    ).ok,
    true
  );

  assert.equal(
    hwAuth.registerCredential(
      {
        credentialId: "cred-yubikey-1",
        userId: "u-1",
        factor: "yubikey",
        algorithm: "EdDSA",
        publicKeySpkiBase64: yubikeySpki,
        signCount: 5,
        requireUserVerification: false
      },
      ctx
    ).ok,
    true
  );

  assert.equal(hwAuth.listUserCredentials("u-1").length, 2);
  // With policy "optional": normal login still optional, but CARTA step_up enforces hardware
  assert.equal(hwAuth.shouldRequireHardwareAuth("u-1", "allow"), false);
  assert.equal(hwAuth.shouldRequireHardwareAuth("u-1", "step_up"), true);

  // User opts into "required" policy
  hwAuth.setUserPolicy("u-1", "required");
  assert.equal(hwAuth.shouldRequireHardwareAuth("u-1", "allow"), true);

  // Verify Passkey assertion (ES256)
  const ch1 = hwAuth.issueChallenge("u-1", "app.lexsank.xyz", ctx);
  assert.equal(ch1.ok, true);
  if (!ch1.ok) return;

  const signed1 = Buffer.from(`app.lexsank.xyz:${ch1.value.challengeBase64Url}:1`, "utf8");
  const sig1 = crypto.sign("sha256", signed1, passkeyPair.privateKey);
  const ver1 = await hwAuth.verifyAssertion(
    {
      challengeId: ch1.value.challengeId,
      credentialId: "cred-passkey-1",
      rpId: "app.lexsank.xyz",
      flags: 0x01 | 0x04, // UP + UV
      signCount: 1,
      signedData: signed1,
      signature: sig1
    },
    ctx
  );
  assert.equal(ver1.ok, true);
  if (ver1.ok) assert.equal(ver1.value.verifiedUser, true);

  // Replay of same challenge must fail
  const replay = await hwAuth.verifyAssertion(
    {
      challengeId: ch1.value.challengeId,
      credentialId: "cred-passkey-1",
      rpId: "app.lexsank.xyz",
      flags: 0x01 | 0x04,
      signCount: 2,
      signedData: signed1,
      signature: sig1
    },
    ctx
  );
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.error.code, "HARDWARE_CHALLENGE_INVALID");

  // Verify YubiKey assertion (EdDSA) + anti-cloning signCount check
  const ch2 = hwAuth.issueChallenge("u-1", "app.lexsank.xyz", ctx);
  assert.equal(ch2.ok, true);
  if (!ch2.ok) return;

  const signed2 = Buffer.from(`app.lexsank.xyz:${ch2.value.challengeBase64Url}:4`, "utf8");
  const sig2 = crypto.sign(null, signed2, yubikeyPair.privateKey);
  const cloneAttempt = await hwAuth.verifyAssertion(
    {
      challengeId: ch2.value.challengeId,
      credentialId: "cred-yubikey-1",
      rpId: "app.lexsank.xyz",
      flags: 0x01, // UP only
      signCount: 4, // <= stored 5 -> clone detected
      signedData: signed2,
      signature: sig2
    },
    ctx
  );
  assert.equal(cloneAttempt.ok, false);
  if (!cloneAttempt.ok) assert.equal(cloneAttempt.error.code, "HARDWARE_CLONE_DETECTED");

  // Valid advancing signCount for YubiKey
  const ch3 = hwAuth.issueChallenge("u-1", "app.lexsank.xyz", ctx);
  assert.equal(ch3.ok, true);
  if (!ch3.ok) return;
  const signed3 = Buffer.from(`app.lexsank.xyz:${ch3.value.challengeBase64Url}:6`, "utf8");
  const sig3 = crypto.sign(null, signed3, yubikeyPair.privateKey);
  const ver3 = await hwAuth.verifyAssertion(
    {
      challengeId: ch3.value.challengeId,
      credentialId: "cred-yubikey-1",
      rpId: "app.lexsank.xyz",
      flags: 0x01,
      signCount: 6,
      signedData: signed3,
      signature: sig3
    },
    ctx
  );
  assert.equal(ver3.ok, true);

  // Unbound signedData (valid signature, but does NOT contain issued challenge) must fail
  const ch4 = hwAuth.issueChallenge("u-1", "app.lexsank.xyz", ctx);
  assert.equal(ch4.ok, true);
  if (!ch4.ok) return;
  const unboundData = Buffer.from("app.lexsank.xyz:wrong-challenge:7", "utf8");
  const unboundSig = crypto.sign(null, unboundData, yubikeyPair.privateKey);
  const ver4 = await hwAuth.verifyAssertion(
    {
      challengeId: ch4.value.challengeId,
      credentialId: "cred-yubikey-1",
      rpId: "app.lexsank.xyz",
      flags: 0x01,
      signCount: 7,
      signedData: unboundData,
      signature: unboundSig
    },
    ctx
  );
  assert.equal(ver4.ok, false);
  if (!ver4.ok) assert.equal(ver4.error.code, "HARDWARE_ASSERTION_INVALID");
});

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}

console.log(`MLS & Hardware Auth Tests: ${passed}/2 passed`);
