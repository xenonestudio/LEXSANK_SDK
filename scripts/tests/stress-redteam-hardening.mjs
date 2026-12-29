// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import {
  canonicalJson,
  compareLex,
  redactObject,
  safeJsonReviver
} from "../../packages/level-0/core-canonical/dist/index.js";
import {
  decryptAesGcm,
  encryptAesGcm,
  hashBounded,
  timingSafeEqualHex
} from "../../packages/level-0/core-crypto/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { evaluateExpression } from "../../packages/level-1/core-eval/dist/index.js";
import { ObservabilityEventRouter } from "../../packages/level-1/core-observability/dist/index.js";
import { FixedBufferPool } from "../../packages/level-1/core-opt/dist/index.js";
import { BackpressureController } from "../../packages/level-1/core-resilience-runtime/dist/index.js";
import { DeterministicJobQueue } from "../../packages/level-1/core-scheduler/dist/index.js";
import { deserializeContract, validateSchema } from "../../packages/level-1/core-schema/dist/index.js";
import { SiemCoffForwarderEngine } from "../../packages/level-1/core-security/dist/index.js";
import { createCanonicalJsonCodec } from "../../packages/level-1/core-transport/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "last_run.json");
const startedAtIso = new Date().toISOString();
const t0All = performance.now();

const results = [];
const metrics = {};

async function runCase(id, name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    results.push({ id, name, status: "PASS", durationMs });
    console.log(`  PASS [${id}] ${name} (${durationMs} ms)`);
  } catch (error) {
    const durationMs = Number((performance.now() - t0).toFixed(2));
    const message = error instanceof Error ? error.message : String(error);
    results.push({ id, name, status: "FAIL", durationMs, error: message });
    console.error(`  FAIL [${id}] ${name} (${durationMs} ms) -> ${message}`);
  }
}

const makeCtx = (tenantId = "t-red", correlationId = "c-red", signal) => ({
  tenantId,
  correlationId,
  ...(signal ? { signal } : {})
});

const userSchema = {
  id: "user",
  version: "1.0.0",
  node: {
    kind: "object",
    properties: {
      name: { schema: { kind: "string", minLength: 1, maxLength: 128 } },
      age: { schema: { kind: "number", integer: true, min: 0, max: 150 } }
    }
  }
};

// 1. LOAD & OVERFLOW (1,000,000 ops + bursts)
await runCase("LOAD-01", "BackpressureController 1,000,000 enqueue/dequeue ops under overflow", async () => {
  const bp = new BackpressureController({
    maxCapacity: 256,
    highWatermark: 200,
    lowWatermark: 64,
    strategy: "DROP_OLDEST"
  });
  const totalOps = 1_000_000;
  let dropped = 0;
  let maxSeenSize = 0;
  const start = performance.now();
  for (let i = 0; i < totalOps; i++) {
    const res = bp.tryEnqueue(i);
    assert.equal(res.ok, true);
    if (res.value.droppedItem !== undefined) dropped++;
    if (bp.size > maxSeenSize) maxSeenSize = bp.size;
    if ((i & 3) === 0) bp.dequeue();
  }
  while (bp.dequeue() !== undefined) {
    // drain
  }
  const elapsedMs = performance.now() - start;
  const opsPerSec = Math.round(totalOps / (elapsedMs / 1000));
  assert.equal(bp.size, 0);
  assert.equal(bp.isSaturated, false);
  assert.ok(maxSeenSize <= 256, `Overflow detected: maxSeenSize=${maxSeenSize}`);
  assert.ok(dropped > 0, "Expected DROP_OLDEST evictions under 1M burst");
  metrics.backpressure1MOpsMs = Number(elapsedMs.toFixed(2));
  metrics.backpressure1MOpsPerSec = opsPerSec;
  metrics.backpressure1MDropped = dropped;
});

await runCase("LOAD-02", "DeterministicJobQueue binary heap 50,000 ops + strict ordering", async () => {
  const cap = 50_000;
  const q = new DeterministicJobQueue(cap);
  const start = performance.now();
  for (let i = 0; i < cap; i++) {
    const res = q.enqueue({
      jobId: `j-${i}`,
      tenantId: "t1",
      topic: "load",
      payloadCanonicalJson: "{}",
      priority: i % 10,
      runAtMs: (i * 17) % 1000,
      sequence: i,
      status: "queued",
      attempts: 0,
      maxAttempts: 1,
      idempotencyKey: undefined,
      leaseOwner: undefined,
      leaseExpiresAtMs: undefined,
      createdAtMs: 0,
      updatedAtMs: 0
    });
    assert.equal(res.ok, true);
  }
  // Overflow check
  const over = q.enqueue({
    jobId: "j-overflow",
    tenantId: "t1",
    topic: "load",
    payloadCanonicalJson: "{}",
    priority: 100,
    runAtMs: 0,
    sequence: cap + 1,
    status: "queued",
    attempts: 0,
    maxAttempts: 1,
    idempotencyKey: undefined,
    leaseOwner: undefined,
    leaseExpiresAtMs: undefined,
    createdAtMs: 0,
    updatedAtMs: 0
  });
  assert.equal(over.ok, false);
  assert.equal(over.error.code, "QUEUE_CAPACITY_EXCEEDED");

  let prev = q.dequeue();
  let count = prev ? 1 : 0;
  while (q.size > 0) {
    const curr = q.dequeue();
    assert.ok(curr !== undefined);
    if (prev) {
      const validOrder =
        prev.priority > curr.priority ||
        (prev.priority === curr.priority && prev.runAtMs < curr.runAtMs) ||
        (prev.priority === curr.priority && prev.runAtMs === curr.runAtMs && prev.sequence < curr.sequence) ||
        (prev.priority === curr.priority &&
          prev.runAtMs === curr.runAtMs &&
          prev.sequence === curr.sequence &&
          compareLex(prev.jobId, curr.jobId) <= 0);
      assert.equal(validOrder, true, `Heap order violation: ${prev.jobId} before ${curr.jobId}`);
    }
    prev = curr;
    count++;
  }
  const elapsedMs = performance.now() - start;
  assert.equal(count, cap);
  metrics.schedulerHeap50kMs = Number(elapsedMs.toFixed(2));
  metrics.schedulerHeap50kOpsPerSec = Math.round((cap * 2) / (elapsedMs / 1000));
});

await runCase("LOAD-03", "FixedBufferPool 100,000 acquire/release cycles + zeroize", async () => {
  const pool = new FixedBufferPool(8, 64);
  const start = performance.now();
  for (let i = 0; i < 100_000; i++) {
    const lease = pool.acquire();
    assert.equal(lease.ok, true);
    assert.equal(lease.value.buffer[0], 0);
    lease.value.buffer[0] = 0xab;
    lease.value.release();
    lease.value.release(); // idempotent double-release
  }
  const elapsedMs = performance.now() - start;
  assert.equal(pool.available, 8);
  metrics.bufferPool100kMs = Number(elapsedMs.toFixed(2));
  metrics.bufferPool100kOpsPerSec = Math.round(100_000 / (elapsedMs / 1000));
});

await runCase("LOAD-04", "ObservabilityEventRouter 10,000 concurrent events + overflow + tenant isolation", async () => {
  const clock = new ManualClock(1000);
  const router = new ObservabilityEventRouter({ clock, maxQueueSize: 2000 });
  let seenTenantA = 0;
  let seenTenantB = 0;

  router.subscribe(
    "sec.**",
    () => {
      seenTenantA++;
    },
    "tenant-a"
  );
  router.subscribe(
    "sec.**",
    () => {
      seenTenantB++;
    },
    "tenant-b"
  );
  router.subscribe("sec.**", () => {
    throw new Error("FORCED_SUBSCRIBER_CRASH");
  });

  const start = performance.now();
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 10_000; i++) {
    const tenant = i % 2 === 0 ? "tenant-a" : "tenant-b";
    const r = router.publish(makeCtx(tenant, `c-${i}`), "sec.login.attempt", { idx: i });
    if (r.ok) accepted++;
    else {
      assert.equal(r.error.code, "QUEUE_FULL");
      rejected++;
    }
  }
  const drainRes = await router.drain();
  const elapsedMs = performance.now() - start;
  assert.equal(drainRes.ok, true);
  assert.equal(accepted, 2000);
  assert.equal(rejected, 8000);
  assert.equal(drainRes.value, 2000);
  assert.equal(seenTenantA, 1000);
  assert.equal(seenTenantB, 1000);
  metrics.eventRouter10kMs = Number(elapsedMs.toFixed(2));
  metrics.eventRouter10kOpsPerSec = Math.round(10_000 / (elapsedMs / 1000));
});

await runCase("LOAD-05", "Crypto 2,000 AES-256-GCM seal/open ops", async () => {
  const key = new Uint8Array(32).fill(0x5a);
  const aad = new TextEncoder().encode("stress-aad");
  const pt = new TextEncoder().encode("lexsank-payload-benchmark");
  const start = performance.now();
  for (let i = 0; i < 2000; i++) {
    const enc = await encryptAesGcm(pt, key, { aad });
    assert.equal(enc.ok, true);
    const dec = await decryptAesGcm(enc.value, key, { aad });
    assert.equal(dec.ok, true);
  }
  const elapsedMs = performance.now() - start;
  metrics.aesGcm2kRoundTripsMs = Number(elapsedMs.toFixed(2));
  metrics.aesGcmOpsPerSec = Math.round(4000 / (elapsedMs / 1000));
});

// 2. OVERSIZED & EMPTY / DEGENERATE PAYLOADS
await runCase("SIZE-01", "Oversized 12MiB payload rejected by hashBounded", async () => {
  const huge = new Uint8Array(12 * 1024 * 1024);
  const res = await hashBounded(huge, "SHA-256", "hex");
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "CRYPTO_PAYLOAD_TOO_LARGE");
});

await runCase("SIZE-02", "Oversized 5MiB string truncated safely & deep/cyclic objects handled", async () => {
  const giant = "A".repeat(5 * 1024 * 1024);
  const redacted = redactObject({ blob: giant });
  assert.ok(redacted.blob.endsWith("...[TRUNCATED]"));
  assert.ok(redacted.blob.length < 5000);

  // Cyclic graph
  const cyclic = { name: "root" };
  cyclic.self = cyclic;
  const safeCyclic = redactObject(cyclic);
  assert.equal(safeCyclic.self, "[CIRCULAR]");

  // Deep nesting (depth 150)
  let deep = { leaf: 1 };
  for (let i = 0; i < 150; i++) {
    deep = { next: deep };
  }
  const safeDeep = redactObject(deep, { maxDepth: 12 });
  assert.ok(canonicalJson(safeDeep).includes("[MAX_DEPTH]"));
});

await runCase("SIZE-03", "Empty, null, undefined, zero-byte & degenerate inputs", async () => {
  assert.equal(validateSchema(userSchema, null).ok, false);
  assert.equal(validateSchema(userSchema, undefined).ok, false);
  assert.equal(validateSchema(userSchema, {}).ok, false);
  assert.equal(validateSchema(userSchema, []).ok, false);
  assert.equal(validateSchema(userSchema, { name: "", age: 0 }).ok, false);
  assert.equal(validateSchema(userSchema, { name: "A", age: Number.NaN }).ok, false);
  assert.equal(validateSchema(userSchema, { name: "A", age: Number.POSITIVE_INFINITY }).ok, false);
  assert.equal(deserializeContract(userSchema, "").ok, false);
  assert.equal(deserializeContract(userSchema, "   ").ok, false);

  const emptyHash = await hashBounded(new Uint8Array(0), "SHA-256", "hex");
  assert.equal(emptyHash.ok, true);
  assert.equal(emptyHash.value.length, 64);
  assert.equal(evaluateExpression("").ok, false);
  assert.equal(evaluateExpression("   ").ok, false);
});

// 3. FORCED ERRORS & CHAOS
await runCase("CHAOS-01", "SiemCoffForwarderEngine forced failure, circuit open & AbortSignal cancellation", async () => {
  const clock = new ManualClock(5000);
  const dlq = [];
  const failingSink = {
    sinkId: "siem-fail",
    async send() {
      throw new Error("SIMULATED_DOWNSTREAM_OUTAGE");
    }
  };
  const engine = new SiemCoffForwarderEngine(
    failingSink,
    {
      write(_env, reason) {
        dlq.push(reason);
      }
    },
    {
      maxRetries: 5,
      baseBackoffMs: 200,
      maxBackoffMs: 1000,
      circuitFailureThreshold: 1,
      circuitResetMs: 30_000
    },
    clock
  );

  // Abort mid-backoff
  const ac = new AbortController();
  const forwardPromise = engine.forward({}, ac.signal);
  setTimeout(() => ac.abort(), 30);
  const abortedRes = await forwardPromise;
  assert.equal(abortedRes.delivered, false);
  assert.equal(dlq.at(-1), "ABORTED");

  // Retry exhaustion opens circuit
  const ac2 = new AbortController();
  const p2 = new SiemCoffForwarderEngine(
    failingSink,
    {
      write(_env, reason) {
        dlq.push(reason);
      }
    },
    {
      maxRetries: 1,
      baseBackoffMs: 1,
      maxBackoffMs: 5,
      circuitFailureThreshold: 1,
      circuitResetMs: 30_000
    },
    clock
  );
  const r2 = await p2.forward({}, ac2.signal);
  assert.equal(r2.delivered, false);
  assert.ok(dlq.at(-1).startsWith("MAX_RETRIES_EXCEEDED:Error"));
  const r3 = await p2.forward({});
  assert.equal(r3.delivered, false);
  assert.equal(dlq.at(-1), "CIRCUIT_OPEN");
});

await runCase("CHAOS-02", "BackpressureController throttled producers abort cleanly with zero leaks", async () => {
  const bp = new BackpressureController({
    maxCapacity: 4,
    highWatermark: 2,
    lowWatermark: 1,
    strategy: "THROTTLE_PRODUCER"
  });
  bp.tryEnqueue("a");
  bp.tryEnqueue("b");
  assert.equal(bp.isSaturated, true);

  const ac = new AbortController();
  const pending = bp.enqueue(makeCtx("t1", "c-wait", ac.signal), "c");
  ac.abort();
  const res = await pending;
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "CONTEXT_ABORTED");
});

// 4. CORRUPTED DATA, PROTOTYPE POLLUTION & SANDBOX ESCAPE ATTEMPTS
await runCase("SEC-01", "Prototype pollution vectors blocked across reviver, schema & codec", async () => {
  const payload =
    '{"name":"ok","age":20,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true}}';
  const parsed = JSON.parse(payload, safeJsonReviver);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "constructor"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "prototype"), false);
  assert.equal({}.polluted, undefined);

  const codec = createCanonicalJsonCodec();
  const decoded = codec.decodeValue(new TextEncoder().encode(payload));
  assert.equal(decoded.ok, true);
  assert.equal({}.polluted, undefined);

  const envPoison = JSON.parse(
    `{"schemaId":"user","schemaVersion":"1.0.0","serializedAt":"2026-12-29T00:00:00.000Z","payload":${payload}}`
  );
  // deserializeContract strips prototype keys via safeJsonReviver before validation
  const contractRes = deserializeContract(userSchema, JSON.stringify(envPoison));
  assert.equal(contractRes.ok, true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.keys(contractRes.value.payload).sort().join(","), "age,name");
});

await runCase("SEC-02", "Malformed JSON, invalid UTF-8 bytes & deeply nested JSON strings rejected", async () => {
  const codec = createCanonicalJsonCodec();
  const badUtf8 = new Uint8Array([0xff, 0xfe, 0x80, 0x00, 0x01]);
  assert.equal(codec.decodeValue(badUtf8).ok, false);

  const truncated = new TextEncoder().encode('{"a":1,"b":"unterminated');
  assert.equal(codec.decodeValue(truncated).ok, false);

  const nestedBrackets = "[".repeat(2000) + "]".repeat(2000);
  const deepJsonRes = deserializeContract(userSchema, nestedBrackets);
  assert.equal(deepJsonRes.ok, false);

  const nullByteRes = deserializeContract(userSchema, '{"a":"\u0000\u0007"}');
  assert.equal(nullByteRes.ok, false);
});

await runCase("SEC-03", "core-eval sandbox blocks code execution & escape vectors", async () => {
  const payloads = [
    "globalThis",
    "process",
    "require('fs')",
    "eval('1+1')",
    "Function('return 1')()",
    "import('node:fs')",
    "a.__proto__",
    "a.constructor.prototype",
    "Object.keys(a)",
    "constructor",
    "__proto__",
    "prototype",
    "danger(1)",
    "1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10"
  ];
  for (const expr of payloads) {
    const res = evaluateExpression(expr, { a: {} }, { limits: { maxSteps: 5 } });
    assert.equal(res.ok, false, `Sandbox FAILED to block expression: ${expr}`);
  }
  assert.equal({}.polluted, undefined);
});

// 5. REPEATED EXTRACTION, TAMPERING & SECRET LEAKAGE
await runCase("SEC-04", "500 AES-GCM ciphertext/IV/tag/AAD tamper attempts yield 0 extractions", async () => {
  const key = new Uint8Array(32).fill(0x77);
  const wrongKey = new Uint8Array(32).fill(0x78);
  const aad = new TextEncoder().encode("tenant:alpha");
  const secret = "ULTRA_SECRET_TOKEN_998877";
  const enc = await encryptAesGcm(new TextEncoder().encode(secret), key, { aad });
  assert.equal(enc.ok, true);

  let leaked = 0;
  for (let i = 0; i < 500; i++) {
    const ct = new Uint8Array(enc.value.ciphertext);
    const iv = new Uint8Array(enc.value.iv);
    const tag = new Uint8Array(enc.value.tag);
    let useKey = key;
    let useAad = aad;

    const mode = i % 5;
    if (mode === 0) ct[i % ct.length] ^= 0xff;
    else if (mode === 1) iv[i % iv.length] ^= 0x01;
    else if (mode === 2) tag[i % tag.length] ^= 0x80;
    else if (mode === 3) useKey = wrongKey;
    else useAad = new TextEncoder().encode("tenant:beta");

    const dec = await decryptAesGcm({ ...enc.value, ciphertext: ct, iv, tag }, useKey, { aad: useAad });
    if (dec.ok) leaked++;
  }
  assert.equal(leaked, 0, `CRITICAL: ${leaked}/500 tampered ciphertexts decrypted`);
});

await runCase("SEC-05", "Repeated secret redaction & timingSafeEqualHex boundary verification", async () => {
  const fakePem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0\n-----END PRIVATE KEY-----";
  const fakeJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
  const fakeBearer = "Bearer super_secret_bearer_token_12345";
  const input = {
    pem: fakePem,
    jwt: fakeJwt,
    auth: fakeBearer,
    password: "MyPassword123!",
    apiKey: "sk-live-secret-9999"
  };

  for (let i = 0; i < 100; i++) {
    const out = canonicalJson(redactObject(input));
    assert.equal(out.includes("MIIEvQIBADAN"), false);
    assert.equal(out.includes("dozjgNryP4J3jVmNHl0w5N"), false);
    assert.equal(out.includes("super_secret_bearer_token_12345"), false);
    assert.equal(out.includes("MyPassword123!"), false);
    assert.equal(out.includes("sk-live-secret-9999"), false);
  }

  const h1 = "abcdef0123456789";
  assert.equal(timingSafeEqualHex(h1, h1), true);
  assert.equal(timingSafeEqualHex(h1, "0bcdef0123456789"), false);
  assert.equal(timingSafeEqualHex(h1, "abcdef0123456780"), false);
  assert.equal(timingSafeEqualHex(h1, "abc"), false);
  assert.equal(timingSafeEqualHex("", ""), true);
});

await runCase("SOAK-01", "5s sustained overload soak (>1M ops/s target, bounded heap)", async () => {
  const bp = new BackpressureController({
    maxCapacity: 512,
    highWatermark: 400,
    lowWatermark: 128,
    strategy: "DROP_OLDEST"
  });
  const pool = new FixedBufferPool(16, 64);
  const heapStartMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const endAt = performance.now() + 5000;
  let ops = 0;
  while (performance.now() < endAt) {
    for (let i = 0; i < 5000; i++) {
      bp.tryEnqueue(i);
      if ((i & 1) === 0) bp.dequeue();
      const lease = pool.acquire();
      if (lease.ok) lease.value.release();
      ops++;
    }
  }
  while (bp.dequeue() !== undefined) {
    // drain
  }
  const heapEndMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const heapDeltaMb = Number((heapEndMb - heapStartMb).toFixed(2));
  assert.equal(bp.size, 0);
  assert.equal(pool.available, 16);
  assert.ok(heapDeltaMb < 64, `Possible memory leak during soak: heapDeltaMb=${heapDeltaMb}`);
  metrics.soak5sTotalOps = ops;
  metrics.soak5sOpsPerSec = Math.round(ops / 5);
  metrics.soak5sHeapDeltaMb = heapDeltaMb;
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
const totalDurationMs = Number((performance.now() - t0All).toFixed(2));

const report = {
  suite: "stress-redteam-hardening",
  startedAt: startedAtIso,
  totalDurationMs,
  passed,
  failed,
  metrics,
  results
};

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), "utf8");

console.log(`\nStress & Red-Team Suite: ${passed} passed, ${failed} failed (${totalDurationMs} ms)`);
console.log(`Metrics: ${JSON.stringify(metrics)}`);
if (failed > 0) process.exit(1);
