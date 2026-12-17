// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { canonicalJson, canonicalEquals, redactObject, CanonicalError } from "@lexsank/core-canonical";
import { ManualClock, MonotonicTelemetryClock, createIdGenerator } from "@lexsank/core-time";
import { createEventEnvelope, KernelError } from "@lexsank/core-kernel";
import { digestHex, timingSafeEqualHex, LruTtlCache, WebCryptoHmacService } from "@lexsank/core-crypto";
import { matchesPattern, PatternIndex } from "@lexsank/core-patterns";
import { abortableSleep, OutboxRelay } from "@lexsank/core-resilience";

import { AesGcmCredentialVault, SessionVerifier } from "@lexsank/core-auth";
import { buildAbacCacheKey, CachedAbacEvaluator } from "@lexsank/core-rbac";
import { applyProfilePatch } from "@lexsank/core-profile";
import { allocateMoney, convertMoney } from "@lexsank/core-currency";
import { findDuplicateEdges, validateRelationGraph } from "@lexsank/core-relations";
import { computeAddressHash } from "@lexsank/core-address";
import { SpanRecorder } from "@lexsank/core-telemetry";
import { WebhookPayloadSigner } from "@lexsank/core-notifications";
import { computeLayoutTreeHash } from "@lexsank/core-layout";
import { computeLineageHash } from "@lexsank/core-identity-media";
import { computeTemplateFingerprintSha256, InferenceGovernanceRouter } from "@lexsank/core-face-mapping";

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const baseCtx = { tenantId: "t1", correlationId: "c1" };

await test("core-canonical: cycle detection, Date equality, -0, redaction", () => {
  const circ = { a: 1 };
  circ.self = circ;
  assert.throws(() => canonicalJson(circ), CanonicalError);
  assert.equal(canonicalEquals(new Date(1000), new Date(2000)), false);
  assert.equal(canonicalEquals(new Date(1000), new Date(1000)), true);
  assert.equal(canonicalEquals(-0, 0), true);
  assert.equal(canonicalEquals(circ, circ), true);

  const d = new Date(5000);
  const red = redactObject({ userPassword: "123", access_token: "abc", createdAt: d, ok: true });
  assert.equal(red.userPassword, "[REDACTED]");
  assert.equal(red.access_token, "[REDACTED]");
  assert.equal(red.createdAt instanceof Date, true);
  assert.equal(red.createdAt.getTime(), 5000);
});

await test("core-time: MonotonicTelemetryClock resists backwards jump", () => {
  const manual = new ManualClock(10_000);
  const mono = new MonotonicTelemetryClock(manual);
  assert.equal(mono.nowMs(), 10_000);
  manual.setMs(9_000);
  assert.equal(mono.nowMs(), 10_000);
});

await test("core-kernel: createEventEnvelope validates metadata & redacts payload", () => {
  const clock = new ManualClock(1000);
  const ids = createIdGenerator(clock);
  const bad = createEventEnvelope({ type: "", payload: {}, context: baseCtx, clock, idGenerator: ids });
  assert.equal(bad.ok, false);
  const good = createEventEnvelope({
    type: "user:created",
    payload: { email: "a@b.com", name: "Ana" },
    context: baseCtx,
    clock,
    idGenerator: ids
  });
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.value.payload.email, "[REDACTED]");
});

await test("core-crypto: WebCryptoHmacService signHex + verifyHex + invalidateKey", async () => {
  const hmac = new WebCryptoHmacService();
  const key = { keyId: "k1", version: 1, secret: new TextEncoder().encode("super-secret-key") };
  const sig = await hmac.signHex(key, "hello-world", baseCtx);
  assert.equal(sig.ok, true);
  if (!sig.ok) return;
  const ver = await hmac.verifyHex(key, "hello-world", sig.value, baseCtx);
  assert.equal(ver.ok, true);
  if (ver.ok) assert.equal(ver.value, true);
  const badVer = await hmac.verifyHex(key, "tampered", sig.value, baseCtx);
  assert.equal(badVer.ok && badVer.value, false);
  assert.equal(hmac.invalidateKey("k1") >= 1, true);
  assert.equal(timingSafeEqualHex(sig.value, sig.value.toUpperCase()), true);
  assert.equal((await digestHex("SHA-256", "abc")).length, 64);

  const cache = new LruTtlCache({ maxEntries: 2, defaultTtlMs: 100, clock: new ManualClock(1000) });
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  assert.equal(cache.get("a"), undefined);
});

await test("core-patterns: wildcard collapse & memoized matching", () => {
  assert.equal(matchesPattern("**:**:**:end", "a:b:c:d:e:end"), true);
  const idx = new PatternIndex(":");
  idx.add("auth:*:read", "r1");
  idx.add("auth:**:read", "r2");
  const matched = idx.match("auth:session:read");
  assert.deepEqual([...matched].sort(), ["r1", "r2"]);
});

await test("core-resilience: abortableSleep cancels & OutboxRelay bounded", async () => {
  const ac = new AbortController();
  const p = abortableSleep(5000, ac.signal);
  ac.abort();
  const res = await p;
  assert.equal(res.ok, false);

  const outbox = new OutboxRelay({ maxEntries: 2 });
  assert.equal(outbox.enqueue("1", {}).ok, true);
  assert.equal(outbox.enqueue("2", {}).ok, true);
  // Active pending items must NEVER be silently dropped
  const overflow = outbox.enqueue("3", {});
  assert.equal(overflow.ok === false && overflow.error.code === "OUTBOX_CAPACITY_EXCEEDED", true);
  assert.ok(outbox.get("1") !== undefined);
  // Once delivered, enqueue purges delivered entry and succeeds
  outbox.markStatus("1", "delivered", 1);
  assert.equal(outbox.enqueue("3", {}).ok, true);
  assert.equal(outbox.get("1"), undefined);
});

await test("core-auth: AES-GCM AAD tenant isolation & SessionVerifier", async () => {
  const vault = new AesGcmCredentialVault();
  const rawKey = new Uint8Array(32).fill(7);
  const enc = await vault.encrypt("v1", rawKey, "secret-token", baseCtx);
  assert.equal(enc.ok, true);
  if (!enc.ok) return;

  const decOk = await vault.decrypt(rawKey, enc.value, baseCtx);
  assert.equal(decOk.ok && decOk.value === "secret-token", true);

  const crossTenant = await vault.decrypt(rawKey, enc.value, { tenantId: "t2", correlationId: "c1" });
  assert.equal(crossTenant.ok, false);

  const clock = new ManualClock(1000);
  const verifier = new SessionVerifier(clock);
  const sOk = verifier.verify({ sessionId: "s1", fingerprintHex: "aabb", expiresAtMs: 2000 }, "AABB", baseCtx);
  assert.equal(sOk.ok, true);
});

await test("core-rbac: canonical ABAC key order independence", () => {
  const k1 = buildAbacCacheKey("t1", { subjectRoles: ["b", "a"], action: "read", resource: "doc", attributes: { x: 1, y: 2 } }, 1);
  const k2 = buildAbacCacheKey("t1", { subjectRoles: ["a", "b"], action: "read", resource: "doc", attributes: { y: 2, x: 1 } }, 1);
  assert.equal(k1, k2);
  let calls = 0;
  const evaluator = new CachedAbacEvaluator(() => { calls++; return true; });
  evaluator.evaluate({ subjectRoles: ["a"], action: "r", resource: "x" }, baseCtx);
  evaluator.evaluate({ subjectRoles: ["a"], action: "r", resource: "x" }, baseCtx);
  assert.equal(calls, 1);
});

await test("core-profile: no-op patch detection via canonicalEquals", () => {
  const p = { id: "u1", tenantId: "t1", version: 1, displayName: "Lex", preferences: { a: 1, b: 2 } };
  const noop = applyProfilePatch(p, { preferences: { b: 2, a: 1 } }, baseCtx);
  assert.equal(noop.ok && noop.value.changed === false, true);
  const crossTenant = applyProfilePatch({ ...p, tenantId: "t-other" }, { displayName: "Blocked" }, baseCtx);
  assert.equal(crossTenant.ok, false);
  if (!crossTenant.ok) {
    assert.equal(crossTenant.error.code, "TENANT_MISMATCH");
    assert.equal(crossTenant.error.statusCode, 403);
  }
});

await test("core-currency: Largest Remainder Method & BigInt convertMoney", () => {
  // 100 split by 1:1:1 -> 34, 33, 33; 10 split by 1:2:5 (total 8) -> exact 1.25, 2.5, 6.25 -> remainders .25, .5, .25 -> 1, 3, 6
  const alloc = allocateMoney({ amountMinor: 10n, currencyCode: "USD", scale: 2 }, [1n, 2n, 5n]);
  assert.equal(alloc.ok, true);
  if (alloc.ok) assert.deepEqual(alloc.value.map((m) => m.amountMinor), [1n, 3n, 6n]);

  const conv = convertMoney({ amountMinor: 100n, currencyCode: "USD", scale: 2 }, "EUR", 2, 9250n, 4, "HALF_EVEN");
  assert.equal(conv.ok && conv.value.amountMinor === 92n, true);
});

await test("core-relations: O(E) duplicate detection & cycle path report", () => {
  const dups = findDuplicateEdges([
    { id: "1", fromId: "A", toId: "B", kind: "owns", metadata: { x: 1, y: 2 } },
    { id: "2", fromId: "A", toId: "B", kind: "owns", metadata: { y: 2, x: 1 } }
  ]);
  assert.equal(dups.length, 1);

  const cyc = validateRelationGraph("A", [
    { id: "1", fromId: "A", toId: "B", kind: "k" },
    { id: "2", fromId: "B", toId: "A", kind: "k" }
  ], baseCtx);
  assert.equal(cyc.ok, false);
  if (!cyc.ok) assert.equal(cyc.error.code, "CYCLE_DETECTED");
});

await test("core-address: deterministic SHA-256 addressHash", async () => {
  const h1 = await computeAddressHash({ countryCode: "us", administrativeArea: "CA", locality: "SF", postalCode: "94105", streetLines: ["  100   Main St "] });
  const h2 = await computeAddressHash({ postalCode: "94105", streetLines: ["100 main st"], locality: "sf", administrativeArea: "ca", countryCode: "US" });
  assert.equal(h1, h2);
});

await test("core-telemetry, core-notifications, core-layout, core-identity-media, core-face-mapping", async () => {
  const manual = new ManualClock(5000);
  const rec = new SpanRecorder({ clock: new MonotonicTelemetryClock(manual) });
  const h = rec.startSpan("auth:login", baseCtx);
  assert.equal(h.ok, true);
  if (h.ok) {
    manual.setMs(4000);
    const sp = rec.finishSpan(h.value, { password: "secret" });
    assert.equal(sp.ok && sp.value && sp.value.endTimeMs >= sp.value.startTimeMs && sp.value.attributes.password === "[REDACTED]", true);
  }

  const signer = new WebhookPayloadSigner();
  const signed = await signer.sign({ keyId: "w1", version: 1, secret: new TextEncoder().encode("whsec") }, { b: 2, a: 1 }, baseCtx);
  assert.equal(signed.ok && signed.value.canonicalBody === '{"a":1,"b":2}', true);

  const l1 = await computeLayoutTreeHash({ id: "r", type: "box", props: { b: 2, a: 1 } }, baseCtx);
  const l2 = await computeLayoutTreeHash({ id: "r", type: "box", props: { a: 1, b: 2 } }, baseCtx);
  assert.equal(l1.ok && l2.ok && l1.value === l2.value, true);

  const lin = await computeLineageHash("abc123", "parent456");
  assert.equal(lin.length, 64);

  const badEmb = await computeTemplateFingerprintSha256([0.1, Number.NaN], "v1");
  assert.equal(badEmb.ok, false);
  const router = new InferenceGovernanceRouter([{ pattern: "face:verify:*", target: "local_webgpu" }]);
  const route = router.route("face:verify:live", baseCtx);
  assert.equal(route.ok && route.value === "local_webgpu", true);
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = { timestamp: new Date().toISOString(), total: results.length, passed, failedCount: failed.length, failed };

const reportPath = path.resolve(".antigravity/test_reports/last_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Tests: ${passed}/${results.length} passed`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
