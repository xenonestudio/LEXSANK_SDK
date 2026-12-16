// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { canonicalJson, canonicalEquals, redactObject, CanonicalError } from "@lexsank/core-canonical";
import { ManualClock, MonotonicTelemetryClock, createIdGenerator } from "@lexsank/core-time";
import { createEventEnvelope, err, ok, KernelError } from "@lexsank/core-kernel";
import { digestHex, timingSafeEqualHex, LruTtlCache, WebCryptoHmacService, safeRandomBytes, zeroize } from "@lexsank/core-crypto";
import { matchesPattern, PatternIndex } from "@lexsank/core-patterns";
import { abortableSleep, OutboxRelay, InMemoryIdempotencyStore, SlidingWindowRateLimiter } from "@lexsank/core-resilience";

import { AesGcmCredentialVault, SessionVerifier, AdaptiveTrustEvaluator } from "@lexsank/core-auth";
import { buildAbacCacheKey, CachedAbacEvaluator, RolePermissionRegistry } from "@lexsank/core-rbac";
import { applyProfilePatch, projectPublicProfile } from "@lexsank/core-profile";
import { allocateMoney, convertMoney, ExchangeRateProvider } from "@lexsank/core-currency";
import { findDuplicateEdges, validateRelationGraph } from "@lexsank/core-relations";
import { computeAddressHash, GeocodingGateway } from "@lexsank/core-address";
import { SpanRecorder } from "@lexsank/core-telemetry";
import { NotificationDispatcher, WebhookPayloadSigner } from "@lexsank/core-notifications";
import { computeLayoutTreeHash, normalizeLayoutTree } from "@lexsank/core-layout";
import { computeLineageHash, MediaAclEvaluator } from "@lexsank/core-identity-media";
import {
  computeTemplateFingerprintSha256,
  InferenceGovernanceRouter,
  TemporalFaceTracker,
  LivenessVerifier,
  verifyModelArtifactIntegrity
} from "@lexsank/core-face-mapping";

const results = [];
const metrics = {};

async function scenario(category, name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    results.push({ category, name, ok: true, ms: Number((performance.now() - t0).toFixed(2)) });
  } catch (e) {
    results.push({
      category,
      name,
      ok: false,
      ms: Number((performance.now() - t0).toFixed(2)),
      error: e instanceof Error ? e.message : String(e)
    });
  }
}

const baseCtx = { tenantId: "tenant-alpha", correlationId: "corr-001", actorId: "usr-01" };

// 1. PROGRESO Y FUNCIONAMIENTO (End-to-End Multi-Module Pipeline)
await scenario("PROGRESO", "Flujo E2E: Auth -> RBAC -> Profile -> Currency -> Telemetry -> Notifications", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const mono = new MonotonicTelemetryClock(clock);
  const ids = createIdGenerator(clock);
  const recorder = new SpanRecorder({ clock: mono, idGenerator: ids });

  const spanH = recorder.startSpan("pipeline:checkout", baseCtx);
  assert.equal(spanH.ok, true);

  const vault = new AesGcmCredentialVault({ clock });
  const key = new Uint8Array(32).fill(42);
  const enc = await vault.encrypt("k-main", key, "session-secret-xyz", baseCtx);
  assert.equal(enc.ok, true);

  const roles = new RolePermissionRegistry();
  roles.register("billing_admin", "billing:invoice:*");
  assert.equal(roles.hasPermission(["billing_admin"], "billing:invoice:create"), true);

  const prof = { id: "u1", tenantId: baseCtx.tenantId, version: 1, displayName: "Alice", preferences: { lang: "es" } };
  const patched = applyProfilePatch(prof, { displayName: "Alice M." }, baseCtx);
  assert.equal(patched.ok && patched.value.changed && patched.value.profile.version === 2, true);

  const split = allocateMoney({ amountMinor: 1000n, currencyCode: "USD", scale: 2 }, [1n, 1n, 1n]);
  assert.equal(split.ok && split.value.reduce((s, m) => s + m.amountMinor, 0n) === 1000n, true);

  const signer = new WebhookPayloadSigner(new WebCryptoHmacService({ clock }), clock);
  const signed = await signer.sign({ keyId: "wh1", version: 1, secret: key }, { event: "checkout.ok" }, baseCtx);
  assert.equal(signed.ok, true);

  clock.advanceBy(25);
  if (spanH.ok) {
    const doneSpan = recorder.finishSpan(spanH.value, { apiKey: "leak-attempt", totalMinor: "1000" });
    assert.equal(doneSpan.ok && doneSpan.value?.attributes.apiKey === "[REDACTED]", true);
  }
});

// 2. SATURACIÓN Y CARGA
await scenario("SATURACION", "LruTtlCache + OutboxRelay + IdempotencyStore + FaceTracker bajo 20,000 escrituras", () => {
  const clock = new ManualClock(1000);
  const lru = new LruTtlCache({ maxEntries: 500, defaultTtlMs: 5000, clock });
  const outbox = new OutboxRelay({ maxEntries: 500 });
  const idem = new InMemoryIdempotencyStore({ maxEntries: 500, defaultTtlMs: 5000, clock });
  const tracker = new TemporalFaceTracker({ clock, maxTracks: 128 });

  const t0 = performance.now();
  for (let i = 0; i < 20_000; i++) {
    lru.set(`k-${i}`, i);
    outbox.enqueue(`o-${i}`, { i });
    idem.set(`id-${i}`, i);
    if (i < 2000) {
      tracker.update({ x: i * 100, y: 0, width: 10, height: 10 });
    }
  }
  const elapsedMs = performance.now() - t0;
  metrics.saturation20kMs = Number(elapsedMs.toFixed(2));

  assert.equal(lru.size, 500);
  assert.equal(lru.get("k-0"), undefined);
  assert.equal(lru.get("k-19999"), 19999);
  assert.equal(outbox.get("o-0")?.id, "o-0"); // Pending events preserved (never silently dropped)
  assert.equal(outbox.get("o-19999"), undefined);
  assert.equal(idem.get("id-0"), undefined);
  assert.equal(idem.get("id-19999"), 19999);
  assert.ok(elapsedMs < 2000, `Saturation too slow: ${elapsedMs}ms`);
});

await scenario("SATURACION", "PatternIndex + findDuplicateEdges con 5,000 reglas/aristas", () => {
  const idx = new PatternIndex(":");
  for (let i = 0; i < 5000; i++) {
    idx.add(`svc:mod${i % 50}:*`, `role-${i}`);
  }
  const t0 = performance.now();
  const hits = idx.match("svc:mod25:read");
  const patternMs = performance.now() - t0;
  metrics.patternLookup5kMs = Number(patternMs.toFixed(2));
  assert.equal(hits.length, 100);
  assert.ok(patternMs < 200);

  const edges = [];
  for (let i = 0; i < 5000; i++) {
    edges.push({ id: `e-${i}`, fromId: `n-${i % 1000}`, toId: `n-${(i + 1) % 1000}`, kind: "rel", metadata: { w: i % 5 } });
  }
  const t1 = performance.now();
  const dups = findDuplicateEdges(edges);
  const dupMs = performance.now() - t1;
  metrics.duplicateEdges5kMs = Number(dupMs.toFixed(2));
  assert.ok(dups.length > 0);
  assert.ok(dupMs < 500);
});

// 3. FUERZA BRUTA Y SEGURIDAD CRIPTOGRÁFICA
await scenario("FUERZA_BRUTA", "2,000 intentos de fuerza bruta HMAC + SessionVerifier + rotación de claves", async () => {
  const hmac = new WebCryptoHmacService();
  const keyV1 = { keyId: "api-key", version: 1, secret: new TextEncoder().encode("secret-v1-32bytes-entropy-000001") };
  const keyV2 = { keyId: "api-key", version: 2, secret: new TextEncoder().encode("secret-v2-32bytes-entropy-000002") };

  const validSig = await hmac.signHex(keyV1, "critical-payload", baseCtx);
  assert.equal(validSig.ok, true);
  if (!validSig.ok) return;

  for (let i = 0; i < 1000; i++) {
    const guess = i.toString(16).padStart(64, "a");
    const res = await hmac.verifyHex(keyV1, "critical-payload", guess, baseCtx);
    assert.equal(res.ok && res.value === false, true);
  }

  // Rotation invalidates v1 and v2 rejects v1 signature
  hmac.invalidateKey("api-key");
  const crossVer = await hmac.verifyHex(keyV2, "critical-payload", validSig.value, baseCtx);
  assert.equal(crossVer.ok && crossVer.value === false, true);

  // Brute force against SessionVerifier
  const clock = new ManualClock(1000);
  const verifier = new SessionVerifier(clock);
  const session = { sessionId: "s-99", fingerprintHex: validSig.value, expiresAtMs: 5000 };
  for (let i = 0; i < 1000; i++) {
    const fake = i.toString(16).padStart(64, "0");
    const r = verifier.verify(session, fake, baseCtx);
    assert.equal(r.ok, false);
  }
  assert.equal(timingSafeEqualHex("abcd", "abcde"), false);
});

// 4. SIMULACIÓN DE FALLOS (CHAOS)
await scenario("CHAOS", "Fallos intermitentes, dead_letter, AbortSignal en vuelo y salto retroactivo de reloj", async () => {
  // ExchangeRateProvider transient failure -> recovers on retry 2
  let rateAttempts = 0;
  const rateProv = new ExchangeRateProvider(async () => {
    rateAttempts++;
    if (rateAttempts < 3) return err(new KernelError({ code: "UPSTREAM_503", message: "temp fail", statusCode: 503 }));
    return ok(9500n);
  }, 2);
  const rateRes = await rateProv.getRateScaled({ baseCurrency: "USD", quoteCurrency: "EUR" }, baseCtx);
  assert.equal(rateRes.ok && rateRes.value === 9500n && rateAttempts === 3, true);

  // NotificationDispatcher total outage -> dead_letter
  const dispatcher = new NotificationDispatcher(async () => {
    return err(new KernelError({ code: "SMTP_DOWN", message: "down", statusCode: 503 }));
  }, { maxRetries: 1 });
  const deadRes = await dispatcher.dispatch("msg-dead-1", { secretToken: "abc" }, baseCtx);
  assert.equal(deadRes.ok, false);

  // AbortSignal mid-backoff cancels immediately
  const ac = new AbortController();
  const geo = new GeocodingGateway(async () => {
    ac.abort();
    return err(new KernelError({ code: "TIMEOUT", message: "timeout", statusCode: 504 }));
  }, { maxRetries: 3 });
  const t0 = performance.now();
  const geoRes = await geo.resolve(
    { countryCode: "US", administrativeArea: "CA", locality: "SF", postalCode: "94105", streetLines: ["1 Main"] },
    { ...baseCtx, signal: ac.signal }
  );
  assert.equal(geoRes.ok, false);
  assert.ok(performance.now() - t0 < 200);

  // Clock jump backwards (-1 hour)
  const manual = new ManualClock(10_000_000);
  const mono = new MonotonicTelemetryClock(manual);
  const rec = new SpanRecorder({ clock: mono });
  const sp = rec.startSpan("chaos:clock", baseCtx);
  assert.equal(sp.ok, true);
  manual.setMs(10_000_000 - 3_600_000);
  if (sp.ok) {
    const fin = rec.finishSpan(sp.value);
    assert.equal(fin.ok && fin.value !== null && fin.value.endTimeMs >= fin.value.startTimeMs, true);
  }
});

// 5. DATOS CORRUPTOS
await scenario("DATOS_CORRUPTOS", "Bit-flipping AES-GCM, hex inválido, ciclos/profundidad > 64, NaN embeddings, ratios inválidos", async () => {
  const vault = new AesGcmCredentialVault();
  const goodKey = new Uint8Array(32).fill(9);
  const badKey = new Uint8Array(13).fill(1); // invalid AES key size

  const badEnc = await vault.encrypt("k1", badKey, "data", baseCtx);
  assert.equal(badEnc.ok, false);

  const enc = await vault.encrypt("k1", goodKey, "sensitive", baseCtx);
  assert.equal(enc.ok, true);
  if (enc.ok) {
    // Bit-flip last hex char of ciphertext
    const flipped = enc.value.ciphertextHex.slice(0, -1) + (enc.value.ciphertextHex.endsWith("0") ? "1" : "0");
    const decFlipped = await vault.decrypt(goodKey, { ...enc.value, ciphertextHex: flipped }, baseCtx);
    assert.equal(decFlipped.ok, false);

    // Odd-length / non-hex IV
    const decBadHex = await vault.decrypt(goodKey, { ...enc.value, ivHex: "zzzzz" }, baseCtx);
    assert.equal(decBadHex.ok, false);
  }

  // Deep layout tree (depth 80 > maxDepth 64)
  let deepNode = { id: "leaf", type: "text" };
  for (let i = 0; i < 80; i++) deepNode = { id: `n-${i}`, type: "box", children: [deepNode] };
  const deepRes = normalizeLayoutTree(deepNode, baseCtx, 64);
  assert.equal(deepRes.ok === false && deepRes.error.code === "MAX_DEPTH_EXCEEDED", true);

  // Cyclic layout tree
  const cyclicLayout = { id: "root", type: "box", children: [{ id: "root", type: "box" }] };
  const cycLayoutRes = await computeLayoutTreeHash(cyclicLayout, baseCtx);
  assert.equal(cycLayoutRes.ok === false && cycLayoutRes.error.code === "LAYOUT_CYCLE_DETECTED", true);

  // Deep relation graph (> 64)
  const deepEdges = [];
  for (let i = 0; i < 70; i++) deepEdges.push({ id: `e${i}`, fromId: `v${i}`, toId: `v${i + 1}`, kind: "next" });
  const deepGraphRes = validateRelationGraph("v0", deepEdges, baseCtx, { maxDepth: 64 });
  assert.equal(deepGraphRes.ok === false && deepGraphRes.error.code === "MAX_DEPTH_EXCEEDED", true);

  // Corrupt biometric embeddings
  assert.equal((await computeTemplateFingerprintSha256([], "v1")).ok, false);
  assert.equal((await computeTemplateFingerprintSha256([0.5, Number.POSITIVE_INFINITY], "v1")).ok, false);

  // Corrupt currency inputs
  assert.equal(allocateMoney({ amountMinor: 100n, currencyCode: "USD", scale: 2 }, [-1n, 2n]).ok, false);
  assert.equal(convertMoney({ amountMinor: 100n, currencyCode: "USD", scale: 2 }, "EUR", 2, 0n, 4).ok, false);
});

// 6. INTENTOS DE INYECCIÓN, PROTOTYPE POLLUTION Y ReDoS
await scenario("INYECCION", "Prototype pollution (__proto__/constructor), ReDoS wildcards, XSS/SQLi y fuga de PII", async () => {
  // Prototype pollution attempt via JSON.parse payload
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"pwned":true}},"nested":{"clientSecret":"top-secret","userEmail":"x@y.com"}}');
  const redacted = redactObject(malicious);
  assert.equal(({}).polluted, undefined);
  assert.equal(({}).pwned, undefined);
  assert.equal(redacted.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(redacted, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(redacted, "constructor"), false);
  assert.equal(redacted.nested.clientSecret, "[REDACTED]");
  assert.equal(redacted.nested.userEmail, "[REDACTED]");

  // Prototype pollution attempt in profile patch
  const prof = { id: "u1", tenantId: baseCtx.tenantId, version: 1, displayName: "Safe", preferences: {} };
  const patchRes = applyProfilePatch(prof, { preferences: malicious }, baseCtx);
  assert.equal(patchRes.ok, true);
  assert.equal(({}).polluted, undefined);
  if (patchRes.ok) {
    const pub = projectPublicProfile(patchRes.value.profile, ["preferences"]);
    assert.equal(pub.preferences.nested.clientSecret, "[REDACTED]");
  }

  // ReDoS wildcard pattern attack (must finish in < 50ms)
  const evilPattern = Array(30).fill("**").join(":") + ":end";
  const evilTarget = Array(30).fill("a").join(":") + ":miss";
  const t0 = performance.now();
  const matched = matchesPattern(evilPattern, evilTarget);
  const redosMs = performance.now() - t0;
  metrics.redosCheckMs = Number(redosMs.toFixed(2));
  assert.equal(matched, false);
  assert.ok(redosMs < 50, `Potential ReDoS: ${redosMs}ms`);

  // Null-byte / XSS / SQLi strings in EventEnvelope & AddressHash (no crash, deterministic hash, redaction intact)
  const clock = new ManualClock(2000);
  const ids = createIdGenerator(clock);
  const env = createEventEnvelope({
    type: "audit:input",
    payload: {
      note: "<script>alert(1)</script>'; DROP TABLE users;--\0",
      authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.secret"
    },
    context: baseCtx,
    clock,
    idGenerator: ids
  });
  assert.equal(env.ok && env.value.payload.authorization === "[REDACTED]", true);

  const addrHash = await computeAddressHash({
    countryCode: "US",
    administrativeArea: "CA",
    locality: "SF'; DROP TABLE addr;--",
    postalCode: "94105",
    streetLines: ["<img src=x onerror=alert(1)>"]
  });
  assert.equal(addrHash.length, 64);

  // Media ACL + Face router deny unauthorized wildcard escapes
  const acl = new MediaAclEvaluator();
  assert.equal(acl.canAccess(["media:t1:u1:avatar"], "media:t1:u2:avatar"), false);
  const router = new InferenceGovernanceRouter([{ pattern: "face:local:*", target: "local_wasm" }]);
  assert.equal(router.route("face:cloud:admin", baseCtx).ok, false);
});

// 7. DEFENSAS AMENAZAS 2024-2026 (RDSEED, LLMjacking, CARTA, Deepfake/Liveness, Supply Chain, Debug/pprof)
await scenario("AMENAZAS_2024_2026", "RDSEED fallo entropía, LLMjacking quota, CARTA, Liveness anti-deepfake, SHA-256 modelo y bloqueo pprof", async () => {
  // 1. RDSEED Silent Failure + zeroize
  const brokenRng = (buf) => buf.fill(0);
  const badEntropy = safeRandomBytes(16, brokenRng);
  assert.equal(badEntropy.ok === false && badEntropy.error.code === "ENTROPY_FAILURE", true);

  const vault = new AesGcmCredentialVault();
  const key = new Uint8Array(32).fill(5);
  const encBlocked = await vault.encrypt("k1", key, "secret", baseCtx, brokenRng);
  assert.equal(encBlocked.ok, false);
  zeroize(key);
  assert.equal(key.every((b) => b === 0), true);

  // 2. LLMjacking / Inference quota defense
  const clock = new ManualClock(10_000);
  const limiter = new SlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000, clock });
  const router = new InferenceGovernanceRouter([{ pattern: "face:cloud:*", target: "server_cloud" }], limiter);
  assert.equal(router.route("face:cloud:verify", baseCtx).ok, true);
  assert.equal(router.route("face:cloud:verify", baseCtx).ok, true);
  const throttled = router.route("face:cloud:verify", baseCtx);
  assert.equal(throttled.ok === false && throttled.error.code === "INFERENCE_QUOTA_EXCEEDED", true);

  // 3. CARTA AdaptiveTrustEvaluator
  const carta = new AdaptiveTrustEvaluator({ clock });
  const low = carta.evaluateTrustScore({ sessionId: "s1" }, baseCtx);
  assert.equal(low.ok && low.value.decision === "allow", true);
  const med = carta.evaluateTrustScore({ sessionId: "s1", deviceFingerprintShift: true }, baseCtx);
  assert.equal(med.ok && med.value.decision === "step_up", true);
  const high = carta.evaluateTrustScore({ sessionId: "s1", impossibleTravel: true, burstRequestsPerMin: 200 }, baseCtx);
  assert.equal(high.ok && high.value.decision === "revoke", true);
  assert.equal(carta.isRevoked("s1"), true);

  // 4. Anti-Deepfake Liveness (server-issued challenge + forged nonce rejection) + Model Integrity SHA-256
  const liveness = new LivenessVerifier({ clock, minScore: 0.85 });
  const forged = liveness.verify({ challengeNonce: "client-forged-nonce", livenessScore: 0.99, issuedAtMs: 9000, expiresAtMs: 20_000 }, baseCtx);
  assert.equal(forged.ok === false && forged.error.code === "LIVENESS_FAILED", true);

  const ch1 = liveness.issueChallenge(10_000);
  assert.equal(ch1.ok, true);
  if (ch1.ok) {
    const deepfake = liveness.verify({ ...ch1.value, livenessScore: 0.42 }, baseCtx);
    assert.equal(deepfake.ok === false && deepfake.error.code === "LIVENESS_FAILED", true);
  }

  const ch2 = liveness.issueChallenge(10_000);
  assert.equal(ch2.ok, true);
  if (ch2.ok) {
    const liveOk = liveness.verify({ ...ch2.value, livenessScore: 0.96 }, baseCtx);
    assert.equal(liveOk.ok, true);
    const replay = liveness.verify({ ...ch2.value, livenessScore: 0.96 }, baseCtx);
    assert.equal(replay.ok === false && replay.error.code === "LIVENESS_REPLAY_DETECTED", true);
  }

  const goodHash = "a".repeat(64);
  assert.equal(verifyModelArtifactIntegrity(goodHash, goodHash).ok, true);
  assert.equal(verifyModelArtifactIntegrity(goodHash, "b".repeat(64)).ok, false);

  // 5. Telemetry debug/pprof block + maxAttributes cap
  const rec = new SpanRecorder({ maxAttributes: 2 });
  const blockedSpan = rec.startSpan("gpu:debug:pprof", baseCtx);
  assert.equal(blockedSpan.ok === false && blockedSpan.error.code === "SPAN_BLOCKED", true);
  const okSpan = rec.startSpan("api:req", baseCtx);
  assert.equal(okSpan.ok, true);
  if (okSpan.ok) {
    const fin = rec.finishSpan(okSpan.value, { a: 1, b: 2, c: 3, d: 4 });
    assert.equal(fin.ok && fin.value !== null && Object.keys(fin.value.attributes).length === 2, true);
  }
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = {
  timestamp: new Date().toISOString(),
  total: results.length,
  passed,
  failedCount: failed.length,
  metrics,
  results
};

const reportPath = path.resolve(".antigravity/test_reports/stress_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Stress/Chaos/Security: ${passed}/${results.length} passed | metrics=${JSON.stringify(metrics)}`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
