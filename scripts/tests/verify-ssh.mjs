// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  DEFAULT_SSH_ALGORITHMS,
  ForwardPolicyEngine,
  SshChannelManager,
  negotiateAlgorithms,
  validateOpenSshCertificate,
  validateSshBanner
} from "../../packages/level-1/core-ssh/dist/index.js";

// 1. Banner validation & secure algorithm negotiation
{
  assert.equal(validateSshBanner("SSH-2.0-OpenSSH_9.6\r\n").ok, true);
  assert.equal(validateSshBanner("SSH-1.99-Legacy").ok, false);

  const okNeg = negotiateAlgorithms(DEFAULT_SSH_ALGORITHMS);
  assert.equal(okNeg.ok, true);
  assert.equal(okNeg.value.compression, "none");

  const weakNeg = negotiateAlgorithms({
    kex: ["diffie-hellman-group1-sha1"],
    hostKey: ["ssh-rsa"],
    cipher: ["aes128-cbc"],
    mac: ["hmac-sha1"],
    compression: ["zlib"]
  });
  assert.equal(weakNeg.ok, false);
  assert.equal(weakNeg.error.code, "SSH_ALGO_NEGOTIATION_FAILED");
}

// 2. OpenSSH certificate validation (CA trust, expiry, principal, critical options)
{
  const clock = new FixedClock(5_000);
  const baseCert = {
    serial: "42",
    certType: "user",
    keyId: "ops",
    validPrincipals: ["deploy"],
    validAfterMs: 1_000,
    validBeforeMs: 10_000,
    criticalOptions: {},
    extensions: {},
    caFingerprintSha256: "ca-1",
    publicKey: { algorithm: "ssh-ed25519", fingerprintSha256: "k-1", publicKeyBlob: new Uint8Array([1]) },
    signatureBytes: new Uint8Array([2]),
    signedBodyBytes: new Uint8Array([3])
  };
  assert.equal(validateOpenSshCertificate(baseCert, { expectedPrincipal: "deploy", expectedType: "user", caTrusted: true, revoked: false, clock }).ok, true);
  assert.equal(validateOpenSshCertificate(baseCert, { expectedPrincipal: "root", expectedType: "user", caTrusted: true, revoked: false, clock }).error?.code, "SSH_CERT_PRINCIPAL_MISMATCH");
  assert.equal(validateOpenSshCertificate({ ...baseCert, validBeforeMs: 4_000 }, { expectedPrincipal: "deploy", expectedType: "user", caTrusted: true, revoked: false, clock }).error?.code, "SSH_CERT_EXPIRED");
  assert.equal(validateOpenSshCertificate({ ...baseCert, criticalOptions: { "unknown-opt": "1" } }, { expectedPrincipal: "deploy", expectedType: "user", caTrusted: true, revoked: false, clock }).error?.code, "SSH_CERT_CRITICAL_OPTION_UNSUPPORTED");
}

// 3. Channel manager flow control & forwarding policy (deny-overrides, fail-closed)
{
  const cm = new SshChannelManager(2, 100, 200);
  const c1 = cm.open("exec");
  assert.equal(c1.ok, true);
  assert.equal(cm.open("shell").ok, true);
  assert.equal(cm.open("subsystem").error?.code, "SSH_CHANNEL_LIMIT_EXCEEDED");
  assert.equal(cm.consumeRemoteWindow(c1.value.channelId, 80).value?.remoteWindowBytes, 20);
  assert.equal(cm.consumeRemoteWindow(c1.value.channelId, 50).error?.code, "SSH_CHANNEL_WINDOW_EXHAUSTED");
  assert.equal(cm.adjustRemoteWindow(c1.value.channelId, 500).value?.remoteWindowBytes, 200);
  cm.close(c1.value.channelId);
  assert.equal(cm.activeCount(), 1);

  const fp = new ForwardPolicyEngine([
    { targetPattern: "*.internal", allowedPorts: [443], effect: "allow" },
    { targetPattern: "admin.internal", effect: "deny" }
  ]);
  assert.equal(fp.evaluate("api.internal", 443).ok, true);
  assert.equal(fp.evaluate("admin.internal", 443).error?.code, "SSH_FORWARD_POLICY_DENIED");
  assert.equal(fp.evaluate("evil.example", 443).error?.code, "SSH_FORWARD_POLICY_DENIED");
}

console.log("PASS: core-ssh (3/3 verification groups)");
