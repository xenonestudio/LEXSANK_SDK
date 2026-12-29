// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

import { canonicalJson, redactObject, scanAndRedactString } from "../../packages/level-0/core-canonical/dist/index.js";
import { decryptAesGcm, deriveHkdfSha256, encryptAesGcm, hashBounded } from "../../packages/level-0/core-crypto/dist/index.js";
import { evaluateExpression } from "../../packages/level-1/core-eval/dist/index.js";
import { DirectedGraph } from "../../packages/level-1/core-graph/dist/index.js";
import { DeterministicJobQueue } from "../../packages/level-1/core-scheduler/dist/index.js";
import { deserializeContract, validateSchema } from "../../packages/level-1/core-schema/dist/index.js";
import { StreamMulticast } from "../../packages/level-1/core-stream/dist/index.js";
import { createBinaryTlvCodec } from "../../packages/level-1/core-transport/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "break_limits.json");
const findings = [];
const results = [];

function recordDefect(id, severity, moduleName, summary, detail) {
  findings.push({ id, severity, module: moduleName, summary, detail });
  console.log(`  [DEFECT/${severity}] ${id} (${moduleName}): ${summary} -> ${detail}`);
}

async function probe(id, name, fn) {
  const t0 = performance.now();
  try {
    const out = await fn();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    results.push({ id, name, status: "PASS", durationMs, ...(out ? { detail: out } : {}) });
    console.log(`  PASS [${id}] ${name} (${durationMs} ms)`);
  } catch (err) {
    const durationMs = Number((performance.now() - t0).toFixed(2));
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    results.push({ id, name, status: "FAIL", durationMs, error: msg });
    console.log(`  BREAK [${id}] ${name} (${durationMs} ms) -> ${msg}`);
  }
}

// BREAK-01: canonicalJson & redactObject deep nesting / stack overflow probe
await probe("BREAK-01", "canonicalJson & redactObject nesting depth (500, 2000, 8000)", async () => {
  const makeNested = (depth) => {
    let obj = { leaf: 1 };
    for (let i = 0; i < depth; i++) obj = { n: obj };
    return obj;
  };
  const depths = [500, 2000, 8000];
  const summary = {};
  for (const d of depths) {
    const obj = makeNested(d);
    try {
      const r = redactObject(obj);
      summary[`redact_${d}`] = typeof r === "object" ? "handled" : String(r);
    } catch (e) {
      summary[`redact_${d}`] = `THREW:${e.name}`;
      recordDefect(`D-CAN-R${d}`, "MEDIUM", "core-canonical", `redactObject threw at depth ${d}`, e.message);
    }
    try {
      const s = canonicalJson(obj);
      summary[`canonical_${d}`] = `len=${s.length}`;
    } catch (e) {
      if (e && e.name === "CanonicalError" && e.code === "MAX_DEPTH_EXCEEDED") {
        summary[`canonical_${d}`] = "GUARD:MAX_DEPTH_EXCEEDED";
      } else {
        summary[`canonical_${d}`] = `THREW:${e.name}`;
        recordDefect(
          `D-CAN-C${d}`,
          d <= 2000 ? "HIGH" : "MEDIUM",
          "core-canonical",
          `canonicalJson unexpected throw at depth ${d}`,
          `${e.name}: ${e.message}`
        );
      }
    }
  }
  return summary;
});

// BREAK-02: core-eval parser / AST abuse & extreme math
await probe("BREAK-02", "core-eval deep parens, long chains, huge exponent, weird numbers", async () => {
  const vectors = [
    ["parens_300", "(".repeat(300) + "1" + ")".repeat(300)],
    ["parens_1500", "(".repeat(1500) + "1" + ")".repeat(1500)],
    ["chain_500", "1+".repeat(500) + "1"],
    ["chain_5000", "1+".repeat(5000) + "1"],
    ["huge_ident", "a".repeat(20_000)],
    ["div_neg_zero", "1 / -0"],
    ["mod_zero", "10 % 0"],
    ["nan_input", "x + 1"],
    ["tiny_float", "1e-308 / 1e308"],
    ["huge_float", "1e308 * 1e308"]
  ];
  const summary = {};
  for (const [label, expr] of vectors) {
    try {
      const res = evaluateExpression(expr, { x: Number.NaN });
      summary[label] = res.ok ? `ok:${res.value}` : `err:${res.error?.code}`;
    } catch (e) {
      summary[label] = `THREW:${e.name}`;
      recordDefect(`D-EVAL-${label}`, "HIGH", "core-eval", `Uncaught throw on ${label}`, `${e.name}: ${e.message}`);
    }
  }
  return summary;
});

// BREAK-03: core-schema massive array, massive object & deep payload
await probe("BREAK-03", "core-schema 100k array, 10k object keys & deep nesting", async () => {
  const arrSchema = { id: "arr", version: "1.0.0", node: { kind: "array", items: { kind: "number" } } };
  const bigArr = new Array(100_000).fill(1);
  const tArr = performance.now();
  const rArr = validateSchema(arrSchema, bigArr);
  const arrMs = Number((performance.now() - tArr).toFixed(2));

  const objSchema = { id: "obj", version: "1.0.0", node: { kind: "object", properties: {} } };
  const bigObj = {};
  for (let i = 0; i < 10_000; i++) bigObj[`k${i}`] = i;
  const tObj = performance.now();
  const rObj = validateSchema(objSchema, bigObj, { unknownFields: "strip" });
  const objMs = Number((performance.now() - tObj).toFixed(2));

  let deep = { a: 1 };
  for (let i = 0; i < 1000; i++) deep = { a: deep };
  let deepResult = "";
  try {
    const rd = validateSchema(objSchema, deep);
    deepResult = rd.ok ? "ok" : `err:${rd.error?.code}`;
  } catch (e) {
    deepResult = `THREW:${e.name}`;
    recordDefect("D-SCHEMA-DEEP", "HIGH", "core-schema", "validateSchema threw on depth 1000", e.message);
  }

  let desDeep = "";
  try {
    const dd = deserializeContract(objSchema, "[".repeat(1500) + "]".repeat(1500));
    desDeep = dd.ok ? "ok" : `err:${dd.error?.code}`;
  } catch (e) {
    desDeep = `THREW:${e.name}`;
    recordDefect("D-SCHEMA-DESDEEP", "MEDIUM", "core-schema", "deserializeContract threw on deep JSON", e.message);
  }

  return { arrOk: rArr.ok, arrMs, objOk: rObj.ok, objMs, deepResult, desDeep };
});

// BREAK-04: core-graph 5,000-node linear chain + topo sort + lineage
await probe("BREAK-04", "core-graph 5,000-node chain topoSort & lineage (limits & stack)", async () => {
  const g = new DirectedGraph();
  const n = 5000;
  for (let i = 0; i < n; i++) g.addNode({ id: `n${i}`, label: `N${i}` });
  for (let i = 0; i < n - 1; i++) g.addEdge({ id: `e${i}`, from: `n${i}`, to: `n${i + 1}`, label: "next" });
  const t0 = performance.now();
  const topo = g.topologicalSort({ limits: { maxNodes: 10_000, maxEdges: 10_000, maxDepth: 10_000 } });
  const topoMs = Number((performance.now() - t0).toFixed(2));
  const t1 = performance.now();
  const lin = g.traceLineage("n0", "downstream", { limits: { maxNodes: 10_000, maxEdges: 10_000, maxDepth: 10_000 } });
  const linMs = Number((performance.now() - t1).toFixed(2));
  if (!topo.ok) recordDefect("D-GRAPH-TOPO", "LOW", "core-graph", "topoSort failed on 5k chain", topo.error.message);
  if (!lin.ok) recordDefect("D-GRAPH-LIN", "LOW", "core-graph", "traceLineage failed on 5k chain", lin.error.message);
  return { topoOk: topo.ok, topoMs, linOk: lin.ok, linMs };
});

// BREAK-05: core-transport binary TLV codec length-bomb, truncation & depth bomb
await probe("BREAK-05", "core-transport binary TLV codec length-bomb, truncation & depth", async () => {
  const codec = createBinaryTlvCodec();
  const vectors = {
    empty: new Uint8Array(0),
    unknownTag: new Uint8Array([0xff, 0x00, 0x00]),
    hugeStringLen: new Uint8Array([0x05, 0xff, 0xff, 0xff, 0xff, 0x41]),
    hugeBytesLen: new Uint8Array([0x06, 0x7f, 0xff, 0xff, 0xff]),
    hugeArrayLen: new Uint8Array([0x07, 0xff, 0xff, 0xff, 0xff]),
    hugeMapLen: new Uint8Array([0x08, 0xff, 0xff, 0xff, 0xff]),
    truncatedInt: new Uint8Array([0x04, 0x01, 0x02]),
    truncatedFloat: new Uint8Array([0x03, 0x01, 0x02]),
    deepArray120: (() => {
      const b = new Uint8Array(120 * 5 + 1);
      for (let i = 0; i < 120; i++) {
        b[i * 5] = 0x07;
        b[i * 5 + 4] = 1;
      }
      b[120 * 5] = 0x00;
      return b;
    })()
  };
  const summary = {};
  for (const [k, bytes] of Object.entries(vectors)) {
    try {
      const res = codec.decodeValue(bytes);
      summary[k] = res.ok ? "UNEXPECTED_OK" : `err:${res.error.code}`;
      if (res.ok) {
        recordDefect(`D-TLV-${k}`, "HIGH", "core-transport", `TLV accepted malformed vector ${k}`, "Expected decode error");
      }
    } catch (e) {
      summary[k] = `THREW:${e.name}`;
      recordDefect(`D-TLV-${k}`, "HIGH", "core-transport", `TLV threw uncaught on ${k}`, `${e.name}: ${e.message}`);
    }
  }
  return summary;
});

// BREAK-06: core-crypto exact boundaries & invalid key/IV/length abuse
await probe("BREAK-06", "core-crypto exact payload boundary & invalid key/HKDF lengths", async () => {
  const exact = await hashBounded(new Uint8Array(1024), "SHA-256", "hex", { limits: { maxPayloadBytes: 1024 } });
  const over = await hashBounded(new Uint8Array(1025), "SHA-256", "hex", { limits: { maxPayloadBytes: 1024 } });
  const badKey15 = await encryptAesGcm(new Uint8Array([1, 2]), new Uint8Array(15));
  const badKey31 = await encryptAesGcm(new Uint8Array([1, 2]), new Uint8Array(31));
  const badKey33 = await encryptAesGcm(new Uint8Array([1, 2]), new Uint8Array(33));
  const badIv0 = await encryptAesGcm(new Uint8Array([1, 2]), new Uint8Array(32).fill(1), { iv: new Uint8Array(0) });
  const hkdf0 = await deriveHkdfSha256("pw", { salt: new Uint8Array(8), info: new Uint8Array(4), keyLength: 0 });
  const hkdfHuge = await deriveHkdfSha256("pw", { salt: new Uint8Array(8), info: new Uint8Array(4), keyLength: 100_000 });
  const decEmpty = await decryptAesGcm(
    { algorithm: "AES-256-GCM", iv: new Uint8Array(12), ciphertext: new Uint8Array(0), tag: new Uint8Array(16) },
    new Uint8Array(32).fill(1)
  );
  if (badKey15.ok || badKey31.ok || badKey33.ok) {
    recordDefect("D-CRYPTO-KEY", "HIGH", "core-crypto", "AES-GCM accepted non-32-byte key", "Expected rejection");
  }
  if (hkdf0.ok || hkdfHuge.ok) {
    recordDefect("D-CRYPTO-HKDF", "MEDIUM", "core-crypto", "HKDF accepted invalid keyLength", `0=${hkdf0.ok} huge=${hkdfHuge.ok}`);
  }
  return {
    exactOk: exact.ok,
    overOk: over.ok,
    badKey15: badKey15.ok,
    badKey31: badKey31.ok,
    badKey33: badKey33.ok,
    badIv0: badIv0.ok,
    hkdf0: hkdf0.ok,
    hkdfHuge: hkdfHuge.ok,
    decEmpty: decEmpty.ok
  };
});

// BREAK-07: core-canonical ReDoS / pathological string probe (100k chars)
await probe("BREAK-07", "core-canonical scanAndRedactString ReDoS probe (100k pathological)", async () => {
  const cases = {
    repeatedBearer: "Bearer " + "a".repeat(100_000) + "!",
    repeatedJwt: "eyJ" + "a.".repeat(30_000) + "b",
    repeatedPem: "-----BEGIN PRIVATE KEY-----" + "A".repeat(100_000),
    repeatedColon: "password=".repeat(20_000)
  };
  const timings = {};
  for (const [k, s] of Object.entries(cases)) {
    const t0 = performance.now();
    scanAndRedactString(s);
    const ms = Number((performance.now() - t0).toFixed(2));
    timings[k] = ms;
    if (ms > 200) {
      recordDefect(`D-REDOS-${k}`, "HIGH", "core-canonical", `Slow regex scan (${ms}ms) on ${k}`, "Potential ReDoS");
    }
  }
  return timings;
});

// BREAK-08: 4-core sustained worker_threads CPU saturation (8 seconds)
await probe("BREAK-08", "4-core worker_threads sustained saturation (8s)", async () => {
  const workers = 4;
  const durationMs = 8000;
  const workerCode = `
    import { parentPort, workerData } from "node:worker_threads";
    import { canonicalJson, redactObject } from ${JSON.stringify(
      new URL("../../packages/level-0/core-canonical/dist/index.js", import.meta.url).href
    )};
    import { FixedBufferPool } from ${JSON.stringify(
      new URL("../../packages/level-1/core-opt/dist/index.js", import.meta.url).href
    )};
    import { BackpressureController } from ${JSON.stringify(
      new URL("../../packages/level-1/core-resilience-runtime/dist/index.js", import.meta.url).href
    )};

    const pool = new FixedBufferPool(8, 64);
    const bp = new BackpressureController({ maxCapacity: 128, highWatermark: 96, lowWatermark: 32, strategy: "DROP_OLDEST" });
    const endAt = Date.now() + workerData.durationMs;
    let ops = 0;
    while (Date.now() < endAt) {
      for (let i = 0; i < 1000; i++) {
        bp.tryEnqueue(i);
        if ((i & 1) === 0) bp.dequeue();
        const l = pool.acquire();
        if (l.ok) l.value.release();
        if ((i & 63) === 0) canonicalJson(redactObject({ id: i, token: "Bearer secret_token_xyz" }));
        ops++;
      }
    }
    parentPort.postMessage({ ops });
  `;

  const rssStartMb = process.memoryUsage().rss / (1024 * 1024);
  const t0 = performance.now();
  const totals = await Promise.all(
    Array.from({ length: workers }, () => {
      return new Promise((resolve, reject) => {
        const w = new Worker(workerCode, { eval: true, workerData: { durationMs } });
        w.on("message", resolve);
        w.on("error", reject);
        w.on("exit", (code) => {
          if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
        });
      });
    })
  );
  const elapsedMs = performance.now() - t0;
  const totalOps = totals.reduce((acc, r) => acc + r.ops, 0);
  const rssEndMb = process.memoryUsage().rss / (1024 * 1024);
  return {
    workers,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    totalOps,
    opsPerSec: Math.round(totalOps / (elapsedMs / 1000)),
    rssDeltaMb: Number((rssEndMb - rssStartMb).toFixed(2))
  };
});

// BREAK-09: DeterministicJobQueue interleaved enqueue/remove/dequeue churn
await probe("BREAK-09", "DeterministicJobQueue 10k churn (enqueue/remove/dequeue ties)", async () => {
  const q = new DeterministicJobQueue(5000);
  let seq = 0;
  for (let i = 0; i < 5000; i++) {
    q.enqueue({
      jobId: `job-${i}`,
      tenantId: "t1",
      topic: "churn",
      payloadCanonicalJson: "{}",
      priority: i % 3,
      runAtMs: 100,
      sequence: seq++,
      status: "queued",
      attempts: 0,
      maxAttempts: 1,
      createdAtMs: 0,
      updatedAtMs: 0
    });
  }
  let removed = 0;
  for (let i = 0; i < 5000; i += 2) {
    if (q.remove(`job-${i}`)) removed++;
  }
  const missing = q.remove("non-existent");
  let drained = 0;
  let prev = undefined;
  while (q.size > 0) {
    const curr = q.dequeue();
    if (prev && (prev.priority < curr.priority || (prev.priority === curr.priority && prev.sequence > curr.sequence))) {
      recordDefect("D-HEAP-CHURN", "HIGH", "core-scheduler", "Heap order violated after remove() churn", `${prev.jobId} vs ${curr.jobId}`);
    }
    prev = curr;
    drained++;
  }
  if (removed !== 2500 || drained !== 2500 || missing !== false) {
    recordDefect("D-HEAP-COUNT", "HIGH", "core-scheduler", "Count mismatch after remove churn", `removed=${removed} drained=${drained}`);
  }
  return { removed, drained, missing };
});

// BREAK-10: StreamMulticast error-storm (50 subscribers, half throwing/rejecting)
await probe("BREAK-10", "StreamMulticast error-storm (50 subscribers, sync throw + async reject)", async () => {
  const mc = new StreamMulticast({ maxSubscribers: 60 });
  let healthyHits = 0;
  for (let i = 0; i < 50; i++) {
    if (i % 3 === 0) mc.subscribe(() => { throw new Error("SYNC_BOOM"); });
    else if (i % 3 === 1) mc.subscribe(async () => { throw new Error("ASYNC_BOOM"); });
    else mc.subscribe(() => { healthyHits++; });
  }
  const count = 200;
  for (let i = 0; i < count; i++) {
    await mc.publish(i);
  }
  const expected = 16 * count;
  if (healthyHits !== expected) {
    recordDefect("D-STREAM-ISO", "MEDIUM", "core-stream", "Healthy subscriber missed events during storm", `got=${healthyHits} expected=${expected}`);
  }
  return { healthyHits, expected };
});

const report = {
  suite: "stress-break-limits",
  timestamp: new Date().toISOString(),
  totalProbes: results.length,
  defectsFound: findings.length,
  findings,
  results
};
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

console.log(`\nBreak-Limits Suite Complete: probes=${results.length} | defectsFound=${findings.length}`);
