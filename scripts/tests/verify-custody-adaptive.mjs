// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { zeroizeBytes } from "../../packages/level-0/core-crypto/dist/index.js";
import {
  createAdaptiveCustodyProvider,
  detectHostingProfile
} from "../../packages/adapters/custody-adaptive/dist/index.js";

const ctx = {
  tenantId: "tenant-custody-test",
  correlationId: "corr-custody-001",
  actorId: "actor-test"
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

// 1. Hosting profile detection across environments
await runTest("detectHostingProfile across cPanel, VPS, Serverless, Confidential", async () => {
  assert.equal(detectHostingProfile({ CPANEL: "1" }), "shared-hosting");
  assert.equal(detectHostingProfile({ CLOUDLINUX: "1", LVE_ID: "1001" }), "shared-hosting");
  assert.equal(detectHostingProfile({ DOCKER_CONTAINER: "1" }), "vps-container");
  assert.equal(detectHostingProfile({ KUBERNETES_SERVICE_HOST: "10.0.0.1" }), "vps-container");
  assert.equal(detectHostingProfile({ AWS_LAMBDA_FUNCTION_NAME: "fn-1" }), "serverless");
  assert.equal(detectHostingProfile({ AWS_NITRO_ENCLAVE: "1" }), "confidential-cloud");
  assert.equal(detectHostingProfile({}), "local-dev");
});

// 2. Shared hosting fallback (no native Rust binary, no TEE -> software-node with caller secret zeroization)
await runTest("Adaptive fallback to software-node on shared hosting", async () => {
  const providerRes = await createAdaptiveCustodyProvider({
    env: { CPANEL: "1" },
    zeroizeCallerSecrets: true
  });
  assert.equal(providerRes.ok, true);
  if (!providerRes.ok) return;

  const provider = providerRes.value;
  const capRes = await provider.getCapabilities();
  assert.equal(capRes.ok, true);
  if (!capRes.ok) return;

  assert.equal(capRes.value.tier, "software-node");
  assert.equal(capRes.value.hostingProfile, "shared-hosting");
  assert.equal(capRes.value.memoryLocked, false);
  assert.ok(capRes.value.fallbackReason && capRes.value.fallbackReason.includes("Native Rust custody binary not found"));

  const secret = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
  const regRes = await provider.registerManagedSecret("master-k1", 1, secret, ctx);
  assert.equal(regRes.ok, true);
  // Caller buffer must be zeroized
  assert.deepEqual(Array.from(secret), [0, 0, 0, 0, 0, 0, 0, 0]);

  const signRes = await provider.signWithManagedKey("master-k1", 1, "custody-payload", ctx);
  assert.equal(signRes.ok, true);
  if (!signRes.ok) return;

  const verifyOk = await provider.verifyWithManagedKey("master-k1", 1, "custody-payload", signRes.value, ctx);
  assert.equal(verifyOk.ok, true);
  if (verifyOk.ok) assert.equal(verifyOk.value, true);

  const verifyBad = await provider.verifyWithManagedKey("master-k1", 1, "tampered", signRes.value, ctx);
  assert.equal(verifyBad.ok, true);
  if (verifyBad.ok) assert.equal(verifyBad.value, false);

  const zeroRes = await provider.zeroizeAll();
  assert.equal(zeroRes.ok, true);
  const afterZero = await provider.signWithManagedKey("master-k1", 1, "custody-payload", ctx);
  assert.equal(afterZero.ok, false);
});

// 3. Simulated TEE Enclave endpoint + measurement verification + AbortSignal
await runTest("TEE Enclave adapter over HTTP with attestation & fail-closed vs fallback", async () => {
  const enclaveKeys = new Map();
  const expectedMeasurement = "a".repeat(64);

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const body = bodyStr ? JSON.parse(bodyStr) : {};
      res.setHeader("Content-Type", "application/json");

      const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "GET" && parsedUrl.pathname === "/v1/attestation") {
        const nonce = parsedUrl.searchParams.get("nonce") ?? "";
        res.end(
          JSON.stringify({
            ok: true,
            data: {
              provider: "aws-nitro-sim",
              enclaveMeasurement: expectedMeasurement,
              nonce,
              signatureHex: "deadbeef",
              issuedAtIso: "2026-12-16T00:00:00.000Z"
            }
          })
        );
        return;
      }
      if (req.method === "POST" && req.url === "/v1/keys/register") {
        enclaveKeys.set(`${body.keyId}@v${body.keyVersion}`, Buffer.from(body.secretBase64, "base64"));
        res.end(JSON.stringify({ ok: true, data: { registered: true } }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/keys/sign") {
        const secret = enclaveKeys.get(`${body.keyId}@v${body.keyVersion}`);
        if (!secret) {
          res.end(JSON.stringify({ ok: false, error: { code: "CUSTODY_KEY_NOT_FOUND", message: "Not found" } }));
          return;
        }
        const sig = crypto
          .createHmac("sha256", secret)
          .update(Buffer.from(body.payloadBase64, "base64"))
          .digest("hex");
        res.end(JSON.stringify({ ok: true, data: { signatureHex: sig } }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/keys/verify") {
        const secret = enclaveKeys.get(`${body.keyId}@v${body.keyVersion}`);
        if (!secret) {
          res.end(JSON.stringify({ ok: false, error: { code: "CUSTODY_KEY_NOT_FOUND", message: "Not found" } }));
          return;
        }
        const sig = crypto
          .createHmac("sha256", secret)
          .update(Buffer.from(body.payloadBase64, "base64"))
          .digest("hex");
        res.end(JSON.stringify({ ok: true, data: { valid: sig === body.signatureHex } }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: { code: "NOT_FOUND", message: "Unknown route" } }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const endpoint = `http://127.0.0.1:${address.port}`;

  try {
    const teeRes = await createAdaptiveCustodyProvider({
      enclaveEndpoint: endpoint,
      expectedEnclaveMeasurement: expectedMeasurement,
      requireTee: true,
      env: { AWS_NITRO_ENCLAVE: "1" }
    });
    assert.equal(teeRes.ok, true);
    if (!teeRes.ok) return;

    const caps = await teeRes.value.getCapabilities();
    assert.equal(caps.ok, true);
    if (caps.ok) {
      assert.equal(caps.value.tier, "tee-enclave");
      assert.equal(caps.value.hostingProfile, "confidential-cloud");
      assert.equal(caps.value.hardwareAttestation, true);
      assert.equal(caps.value.memoryLocked, true);
    }

    const reg = await teeRes.value.registerManagedSecret("tee-key", 1, new Uint8Array([1, 2, 3, 4]), ctx);
    assert.equal(reg.ok, true);
    const sig = await teeRes.value.signWithManagedKey("tee-key", 1, "enclave-msg", ctx);
    assert.equal(sig.ok, true);
    if (sig.ok) {
      const ver = await teeRes.value.verifyWithManagedKey("tee-key", 1, "enclave-msg", sig.value, ctx);
      assert.equal(ver.ok, true);
      if (ver.ok) assert.equal(ver.value, true);
    }

    // Measurement mismatch must fail closed when requireTee=true
    const badMeasure = await createAdaptiveCustodyProvider({
      enclaveEndpoint: endpoint,
      expectedEnclaveMeasurement: "b".repeat(64),
      requireTee: true
    });
    assert.equal(badMeasure.ok, false);
    if (!badMeasure.ok) {
      assert.equal(badMeasure.error.code, "TEE_ATTESTATION_MISMATCH");
    }

    // Measurement mismatch with requireTee=false degrades gracefully to software-node
    const degraded = await createAdaptiveCustodyProvider({
      enclaveEndpoint: endpoint,
      expectedEnclaveMeasurement: "b".repeat(64),
      requireTee: false
    });
    assert.equal(degraded.ok, true);
    if (degraded.ok) {
      const dCaps = await degraded.value.getCapabilities();
      assert.equal(dCaps.ok, true);
      if (dCaps.ok) {
        assert.equal(dCaps.value.tier, "software-node");
        assert.ok(dCaps.value.fallbackReason?.includes("TEE_ATTESTATION_MISMATCH"));
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// 4. zeroizeBytes & requireNative fail-closed check
await runTest("zeroizeBytes & requireNative fail-closed", async () => {
  const buf = new Uint8Array([255, 128, 64, 32]);
  zeroizeBytes(buf);
  assert.deepEqual(Array.from(buf), [0, 0, 0, 0]);

  const strictNative = await createAdaptiveCustodyProvider({ requireNative: true });
  assert.equal(strictNative.ok, false);
  if (!strictNative.ok) {
    assert.equal(strictNative.error.code, "NATIVE_CUSTODY_REQUIRED");
  }

  // Non-loopback plaintext HTTP TEE endpoint must be rejected
  const insecureTee = await createAdaptiveCustodyProvider({
    enclaveEndpoint: "http://example.com:8443",
    requireTee: true
  });
  assert.equal(insecureTee.ok, false);
  if (!insecureTee.ok) {
    assert.equal(insecureTee.error.code, "TEE_INSECURE_ENDPOINT");
  }
});

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}

console.log(`Adaptive Custody Tests: ${passed}/4 passed`);
