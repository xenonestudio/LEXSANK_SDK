// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { canonicalJson } from "../../packages/level-0/core-canonical/dist/index.js";
import {
  decryptAesGcm,
  deriveHkdfSha256,
  encryptAesGcm,
  hashBounded,
  timingSafeEqualHex
} from "../../packages/level-0/core-crypto/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "crypto_kat.json");
const results = [];

async function kat(id, name, fn) {
  try {
    await fn();
    results.push({ id, name, status: "PASS" });
    console.log(`  PASS [${id}] ${name}`);
  } catch (cause) {
    const msg = cause instanceof Error ? cause.message : String(cause);
    results.push({ id, name, status: "FAIL", error: msg });
    console.error(`  FAIL [${id}] ${name} -> ${msg}`);
  }
}

const hexToBytes = (hex) => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};
const bytesToHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// KAT-01: FIPS 180-4 / NIST SHA-256 Official Vectors
await kat("KAT-01", "SHA-256 official NIST vectors (empty & 'abc')", async () => {
  const hEmpty = await hashBounded("", "SHA-256", "hex");
  assert.equal(hEmpty.ok, true);
  assert.equal(
    timingSafeEqualHex(hEmpty.value, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
    true
  );

  const hAbc = await hashBounded("abc", "SHA-256", "hex");
  assert.equal(hAbc.ok, true);
  assert.equal(
    timingSafeEqualHex(hAbc.value, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),
    true
  );
});

// KAT-02: RFC 5869 HKDF-SHA256 Test Case 1
await kat("KAT-02", "HKDF-SHA256 official RFC 5869 Test Case 1", async () => {
  const ikm = hexToBytes("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b");
  const salt = hexToBytes("000102030405060708090a0b0c");
  const info = hexToBytes("f0f1f2f3f4f5f6f7f8f9");
  const expectedOkm = "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865";

  const derived = await deriveHkdfSha256(ikm, { salt, info, keyLength: 42 });
  assert.equal(derived.ok, true);
  assert.equal(timingSafeEqualHex(bytesToHex(derived.value), expectedOkm), true);
});

// KAT-03: AES-256-GCM known-key round-trip + tamper rejection
await kat("KAT-03", "AES-256-GCM round-trip, AAD binding & tag tamper check", async () => {
  const key = hexToBytes("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
  const aad = new TextEncoder().encode("fips-kat-aad:v1");
  const pt = new TextEncoder().encode("LEXSANK_KAT_PAYLOAD_2026");

  const enc = await encryptAesGcm(pt, key, { aad });
  assert.equal(enc.ok, true);
  const dec = await decryptAesGcm(enc.value, key, { aad });
  assert.equal(dec.ok, true);
  assert.equal(new TextDecoder().decode(dec.value), "LEXSANK_KAT_PAYLOAD_2026");

  const badTag = new Uint8Array(enc.value.tag);
  badTag[0] ^= 0x01;
  assert.equal((await decryptAesGcm({ ...enc.value, tag: badTag }, key, { aad })).ok, false);
});

// KAT-04: Proof of Reserves (PoR) Merkle Tree inclusion & tamper detection
await kat("KAT-04", "Merkle Proof-of-Reserves (PoR) inclusion & 1-cent tamper detection", async () => {
  async function hashPair(a, b) {
    const h = await hashBounded(`${a}:${b}`, "SHA-256", "hex");
    assert.equal(h.ok, true);
    return h.value;
  }
  async function leafHash(accountId, balanceCents) {
    const h = await hashBounded(canonicalJson({ accountId, balanceCents }), "SHA-256", "hex");
    assert.equal(h.ok, true);
    return h.value;
  }

  const leaves = await Promise.all([
    leafHash("acct-1", 100_000),
    leafHash("acct-2", 250_000),
    leafHash("acct-3", 50_000),
    leafHash("acct-4", 600_000)
  ]);
  const n01 = await hashPair(leaves[0], leaves[1]);
  const n23 = await hashPair(leaves[2], leaves[3]);
  const root = await hashPair(n01, n23);

  // Verify inclusion of acct-2: sibling leaves[0] (left), then n23 (right)
  const checkN01 = await hashPair(leaves[0], leaves[1]);
  const checkRoot = await hashPair(checkN01, n23);
  assert.equal(timingSafeEqualHex(checkRoot, root), true);

  // Altering acct-2 balance by 1 cent MUST invalidate root
  const tamperedLeaf = await leafHash("acct-2", 250_001);
  const tamperedN01 = await hashPair(leaves[0], tamperedLeaf);
  const tamperedRoot = await hashPair(tamperedN01, n23);
  assert.equal(timingSafeEqualHex(tamperedRoot, root), false);
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ suite: "verify-crypto-kat", passed, failed, results }, null, 2));

console.log(`\nCrypto KAT & PoR Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
