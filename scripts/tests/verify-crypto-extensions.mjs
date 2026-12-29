// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import {
  decryptAesGcm,
  DEFAULT_CRYPTO_BOUNDS,
  deriveHkdfSha256,
  encryptAesGcm,
  hashBounded
} from "../../packages/level-0/core-crypto/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

await test("hashBounded enforces maxPayloadBytes & returns hex/buffer", async () => {
  const h = await hashBounded("lexsank", "SHA-256", "hex");
  assert.equal(h.ok, true);
  assert.equal(h.value.length, 64);

  const buf = await hashBounded("lexsank", "SHA-256", "buffer");
  assert.equal(buf.ok, true);
  assert.equal(buf.value.byteLength, 32);

  const over = await hashBounded("x".repeat(100), "SHA-256", "hex", { limits: { maxPayloadBytes: 10 } });
  assert.equal(over.ok, false);
  assert.equal(over.error.code, "CRYPTO_PAYLOAD_TOO_LARGE");
  assert.equal(DEFAULT_CRYPTO_BOUNDS.maxPayloadBytes, 10_485_760);
});

await test("encryptAesGcm/decryptAesGcm round-trip, AAD & tag tamper detection", async () => {
  const key = new Uint8Array(32);
  key.fill(0x2a);
  const aad = new TextEncoder().encode("ctx:v1");
  const pt = new TextEncoder().encode("classified-payload");

  const enc = await encryptAesGcm(pt, key, { aad });
  assert.equal(enc.ok, true);
  assert.equal(enc.value.iv.byteLength, 12);
  assert.equal(enc.value.tag.byteLength, 16);

  const dec = await decryptAesGcm(enc.value, key, { aad });
  assert.equal(dec.ok, true);
  assert.equal(new TextDecoder().decode(dec.value), "classified-payload");

  const badAad = await decryptAesGcm(enc.value, key, { aad: new TextEncoder().encode("wrong") });
  assert.equal(badAad.ok, false);
  assert.equal(badAad.error.code, "AES_GCM_DECRYPT_FAILED");
});

await test("deriveHkdfSha256 deterministic key derivation", async () => {
  const salt = new TextEncoder().encode("salt-123");
  const info = new TextEncoder().encode("lexsank-kdf");
  const k1 = await deriveHkdfSha256("master-secret", { salt, info, keyLength: 32 });
  const k2 = await deriveHkdfSha256("master-secret", { salt, info, keyLength: 32 });
  const k3 = await deriveHkdfSha256("master-secret", { salt, info: new TextEncoder().encode("other"), keyLength: 32 });
  assert.equal(k1.ok && k2.ok && k3.ok, true);
  assert.deepEqual(k1.value, k2.value);
  assert.notDeepEqual(k1.value, k3.value);
});

console.log(`\nCrypto Extensions Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
