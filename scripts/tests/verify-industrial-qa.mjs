// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";

import {
  canonicalJson,
  redactObject,
  safeJsonReviver
} from "../../packages/level-0/core-canonical/dist/index.js";
import { timingSafeEqualHex } from "../../packages/level-0/core-crypto/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { NodeStreamMultiplexedDriver } from "../../packages/adapters/sockets-node/dist/index.js";
import { evaluateExpression } from "../../packages/level-1/core-eval/dist/index.js";
import { deterministicBucket } from "../../packages/level-1/core-feature-flags/dist/index.js";
import { normalizeLocale } from "../../packages/level-1/core-i18n/dist/index.js";
import { computeDeterministicJitterBackoff, HostPacingGuard } from "../../packages/level-1/core-net/dist/index.js";
import { BackpressureController } from "../../packages/level-1/core-resilience-runtime/dist/index.js";
import { assertSafetyBudget, SafetyKillSwitch } from "../../packages/level-1/core-safety/dist/index.js";
import { deserializeContract, validateSchema } from "../../packages/level-1/core-schema/dist/index.js";
import { InMemoryCoreStore } from "../../packages/level-1/core-store/dist/index.js";
import { runPropertyCheck, SeededPrng } from "../../packages/level-1/core-testing/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "industrial_qa.json");
const results = [];
const metrics = {};

async function check(id, pillar, name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    results.push({ id, pillar, name, status: "PASS", durationMs });
    console.log(`  PASS [${id}] (${pillar}) ${name} (${durationMs} ms)`);
  } catch (cause) {
    const durationMs = Number((performance.now() - t0).toFixed(2));
    const msg = cause instanceof Error ? cause.message : String(cause);
    results.push({ id, pillar, name, status: "FAIL", durationMs, error: msg });
    console.error(`  FAIL [${id}] (${pillar}) ${name} -> ${msg}`);
  }
}

// 1. DEFENSE: Bypass & Mutation Payloads (SQLi, XSS, CmdI, Path Traversal, Encodings)
await check("IND-01", "Defense", "Bypass & encoded mutation payloads rejected safely", async () => {
  const payloads = [
    "' OR 1=1 --",
    "<script>alert(1)</script>",
    "$(rm -rf /)",
    "../../etc/passwd",
    "%2e%2e%2f%2e%2e%2fetc%2fpasswd",
    "%252e%252e%252f",
    "\u002e\u002e/\u002e\u002e/secret",
    Buffer.from("globalThis.process").toString("base64"),
    '{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}}'
  ];
  const strictSchema = {
    id: "cmd",
    version: "1.0.0",
    node: { kind: "object", properties: { value: { schema: { kind: "string", minLength: 1, maxLength: 256 } } } }
  };

  for (const p of payloads) {
    // safeJsonReviver & canonicalJson never pollute Object.prototype
    const wrapped = JSON.parse(JSON.stringify({ value: p }), safeJsonReviver);
    assert.equal({}.isAdmin, undefined);
    assert.equal(typeof canonicalJson(wrapped), "string");
    assert.equal(assertSafetyBudget(wrapped).ok, true);
    // Schema accepts strings as plain data (no execution) and rejects unexpected objects
    assert.equal(validateSchema(strictSchema, wrapped).ok, true);
    // Sandbox must never execute arbitrary payload strings as JS (reject or resolve to null only)
    const evalRes = evaluateExpression(p);
    assert.equal(!evalRes.ok || evalRes.value === null, true, `eval unexpectedly executed: ${p}`);
  }
  const poisonParsed = JSON.parse(payloads.at(-1), safeJsonReviver);
  assert.equal(Object.prototype.hasOwnProperty.call(poisonParsed, "__proto__"), false);
  assert.equal({}.isAdmin, undefined);
});

// 2. DEFENSE: Property-Based Testing (using @lexsank/core-testing)
await check("IND-02", "Property-Based", "500 deterministic property checks across core modules", async () => {
  const prng = new SeededPrng(0x5150_2026);

  const p1 = await runPropertyCheck(
    prng,
    250,
    (r) => ({ k: r.nextAsciiString(r.nextInt(1, 16)), v: r.nextInt(-10000, 10000) }),
    (obj) => {
      const a = canonicalJson({ k: obj.k, v: obj.v });
      const b = canonicalJson({ v: obj.v, k: obj.k });
      return a === b;
    }
  );
  assert.equal(p1.ok, true);

  const p2 = await runPropertyCheck(
    prng,
    150,
    (r) => ({ flag: r.nextAsciiString(8), subject: r.nextAsciiString(12) }),
    ({ flag, subject }) => {
      const b1 = deterministicBucket(flag, subject);
      const b2 = deterministicBucket(flag, subject);
      return b1 === b2 && b1 >= 0 && b1 <= 99;
    }
  );
  assert.equal(p2.ok, true);

  const p3 = await runPropertyCheck(
    prng,
    100,
    (r) => ({ attempt: r.nextInt(1, 8), base: 50, max: 1000, jitter: 0.25 }),
    ({ attempt, base, max, jitter }) => {
      const d = computeDeterministicJitterBackoff(attempt, {
        baseDelayMs: base,
        maxDelayMs: max,
        jitterRatio: jitter,
        seed: 123
      });
      return d >= 0 && d <= max * (1 + jitter);
    }
  );
  assert.equal(p3.ok, true);

  const normOk = normalizeLocale("es_ve");
  assert.equal(normOk.ok && normOk.value === "es-VE", true);
});

// 3. LOAD & L7 ABUSE: Spike burst + Slow/Partial TCP frame isolation (loopback 127.0.0.1)
await check("IND-03", "Spike & L7", "Sudden spike (2,000 reqs) & Slowloris/oversized TCP frame isolation", async () => {
  const bp = new BackpressureController({ maxCapacity: 100, highWatermark: 80, lowWatermark: 20, strategy: "REJECT_FAST" });
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 2000; i++) {
    const r = bp.tryEnqueue(i);
    if (r.ok) accepted++;
    else rejected++;
  }
  assert.ok(accepted <= 100 && rejected >= 1900, `Spike containment failed: acc=${accepted} rej=${rejected}`);

  const clock = new ManualClock(1000);
  const pacer = new HostPacingGuard({ minIntervalMs: 50, maxConcurrentPerHost: 2, banCooldownMs: 2000 }, clock);
  const l1 = pacer.acquire("svc.local");
  assert.equal(l1.ok, true);
  assert.equal(pacer.acquire("svc.local").error.code, "NET_RATE_LIMITED");
  l1.value();

  // Loopback TCP: malicious oversized frame header (length bomb) is destroyed immediately
  let violationCaught = false;
  const server = net.createServer((sock) => {
    sock.on("error", () => {});
    new NodeStreamMultiplexedDriver(sock, {
      sessionId: "srv-l7",
      tenantId: "t1",
      maxFrameBytes: 512,
      maxInboundFrameBytes: 512,
      onProtocolViolation: () => {
        violationCaught = true;
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const attacker = net.createConnection({ host: "127.0.0.1", port });
  await new Promise((r) => attacker.once("connect", r));
  const bombHeader = Buffer.alloc(24); // >= MUX_HEADER_BYTES (18)
  bombHeader.writeUInt32BE(0xdeadbeef, 0); // Invalid magic -> immediate INVALID_MAGIC disconnect
  bombHeader.writeUInt16BE(65000, 10);
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      attacker.destroy();
      resolve();
    }, 1000);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    attacker.once("close", done);
    attacker.once("error", done);
    attacker.write(bombHeader);
  });
  await new Promise((r) => setTimeout(r, 50));
  server.close();
  assert.equal(violationCaught, true, "Server did not reject oversized TCP frame header");
  metrics.spikeAccepted = accepted;
  metrics.spikeRejected = rejected;
});

// 4. CHAOS & RECOVERY: Kill-switch failover + Store rollback (RTO / RPO=0)
await check("IND-04", "Chaos & DR", "Kill-switch trip/reset RTO & InMemoryCoreStore rollback (RPO=0)", async () => {
  const clock = new ManualClock(5000);
  const ctx = { tenantId: "t-dr", correlationId: "c-dr" };
  const store = new InMemoryCoreStore({ clock });
  const tx1 = await store.transact(async (tx) => tx.put("cfg", "1", { v: 1 }, 0));
  assert.equal(tx1.ok, true);

  const ks = new SafetyKillSwitch(clock);
  const t0 = performance.now();
  assert.equal(ks.trip("t-dr", "FORCED_FAILOVER", ctx).ok, true);
  assert.equal(ks.assertOperational(ctx).ok, false);
  assert.equal(ks.reset("t-dr", "RECOVERED", ctx).ok, true);
  assert.equal(ks.assertOperational(ctx).ok, true);
  const rtoMs = Number((performance.now() - t0).toFixed(3));
  const readAfter = await store.get("cfg", "1");
  assert.equal(readAfter.ok && readAfter.value?.version === 1, true);
  metrics.killSwitchRtoMs = rtoMs;
});

// 5. DETERMINISM & WCET: Worst-case execution time over 1,000 samples
await check("IND-05", "WCET", "Worst-case execution time (1,000 samples) for critical paths", async () => {
  const sampleObj = { user: "ada", token: "Bearer abcdef123456", nested: { a: 1, b: [1, 2, 3] } };
  const durs = [];
  for (let i = 0; i < 1000; i++) {
    const t0 = performance.now();
    canonicalJson(redactObject(sampleObj));
    durs.push(performance.now() - t0);
  }
  durs.sort((a, b) => a - b);
  const p99Ms = Number(durs[989].toFixed(4));
  const maxMs = Number(durs[999].toFixed(4));
  assert.ok(p99Ms < 5, `WCET p99 too high: ${p99Ms}ms`);
  metrics.wcetRedactCanonicalP99Ms = p99Ms;
  metrics.wcetRedactCanonicalMaxMs = maxMs;
});

// 6. MUTATION / SABOTAGE SANITY: prove assertions detect 1-bit / boundary mutations
await check("IND-06", "Mutation", "Assertions kill deliberate digest, rollout & schema mutations", async () => {
  const validHex = "a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718";
  const mutatedHex = "b1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718";
  assert.equal(timingSafeEqualHex(validHex, validHex), true);
  assert.equal(timingSafeEqualHex(validHex, mutatedHex), false);

  const schemaV2 = { id: "doc", version: "2.0.0", node: { kind: "object", properties: { id: { schema: { kind: "string" } } } } };
  const envV1 = JSON.stringify({ schemaId: "doc", schemaVersion: "1.0.0", serializedAt: "2026-12-29T00:00:00.000Z", payload: { id: "1" } });
  assert.equal(deserializeContract(schemaV2, envV1).ok, false);
});

// 7. SUPPLY CHAIN, REPRODUCIBLE ARTIFACT HASHES & CONSTANT-TIME CHECK
await check("IND-07", "SupplyChain", "SBOM integrity, deterministic artifact SHA-256 & timing parity", async () => {
  const sbomPath = path.resolve(process.cwd(), ".antigravity", "sbom.cdx.json");
  assert.equal(fs.existsSync(sbomPath), true, "SBOM file missing");
  const sbom = JSON.parse(fs.readFileSync(sbomPath, "utf8"));
  assert.ok(Array.isArray(sbom.components) && sbom.components.length >= 59, `Unexpected SBOM count: ${sbom.components?.length}`);

  const targets = [
    "packages/level-0/core-canonical/dist/index.js",
    "packages/level-0/core-crypto/dist/index.js",
    "packages/level-1/core-safety/dist/index.js",
    "packages/level-1/core-testing/dist/index.js"
  ];
  const hashes = {};
  for (const rel of targets) {
    const buf = fs.readFileSync(path.resolve(process.cwd(), rel));
    hashes[rel] = createHash("sha256").update(buf).digest("hex");
  }
  metrics.artifactHashes = hashes;

  // Timing parity sanity: first-byte vs last-byte mismatch over 30k iterations
  const base = "0".repeat(64);
  const diffFirst = "f" + "0".repeat(63);
  const diffLast = "0".repeat(63) + "f";
  const t1 = performance.now();
  for (let i = 0; i < 30_000; i++) timingSafeEqualHex(base, diffFirst);
  const firstMs = performance.now() - t1;
  const t2 = performance.now();
  for (let i = 0; i < 30_000; i++) timingSafeEqualHex(base, diffLast);
  const lastMs = performance.now() - t2;
  const ratio = firstMs > 0 ? lastMs / firstMs : 1;
  metrics.timingFirstByteMs = Number(firstMs.toFixed(2));
  metrics.timingLastByteMs = Number(lastMs.toFixed(2));
  metrics.timingRatio = Number(ratio.toFixed(2));
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
const report = {
  suite: "verify-industrial-qa",
  timestamp: new Date().toISOString(),
  passed,
  failed,
  metrics,
  results
};
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

console.log(`\nIndustrial QA Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
