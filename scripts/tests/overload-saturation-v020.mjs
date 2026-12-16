// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { generateEd25519KeyPair, LruTtlCache } from "@lexsank/core-crypto";
import { ok } from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import { InMemoryIdempotencyStore, OutboxRelay, SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { ManualClock } from "@lexsank/core-time";
import { findDuplicateEdges, validateRelationGraph } from "@lexsank/core-relations";
import { TemporalFaceTracker } from "@lexsank/core-face-mapping";
import {
  FrameReassembler,
  MultiplexedChannelScheduler,
  StreamFrameAccumulator
} from "@lexsank/core-transport";
import { HdrHistogram, LockFreeRingBuffer, MetricsCollector } from "@lexsank/core-telemetry";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";

const reportItems = [];
const gcFn = globalThis.gc;
if (gcFn) gcFn();
const heapStartKb = Number((process.memoryUsage().heapUsed / 1024).toFixed(2));

async function runOverload(name, fn) {
  const t0 = performance.now();
  const detail = await fn();
  const ms = Number((performance.now() - t0).toFixed(2));
  reportItems.push({ name, ms, ok: true, detail });
}

// 1. 100,000 writes on bounded structures + RateLimiter flood
await runOverload("100k Bounded Cache/Outbox/Idempotency/RateLimiter + 10k FaceTracker", () => {
  const clock = new ManualClock(1_000_000);
  const lru = new LruTtlCache({ maxEntries: 1024, defaultTtlMs: 10_000, clock });
  const outbox = new OutboxRelay({ maxEntries: 1024 });
  const idem = new InMemoryIdempotencyStore({ maxEntries: 1024, defaultTtlMs: 10_000, clock });
  const limiter = new SlidingWindowRateLimiter({ maxRequests: 1000, windowMs: 60_000, maxEntries: 512, clock });
  const tracker = new TemporalFaceTracker({ clock, maxTracks: 128 });

  let blockedRequests = 0;
  for (let i = 0; i < 100_000; i++) {
    lru.set(`k-${i}`, i);
    outbox.enqueue(`o-${i}`, { i });
    idem.set(`id-${i}`, i);
    const r = limiter.consume(`tenant-${i % 10}`);
    if (!r.ok) blockedRequests++;
    if (i < 10_000) {
      tracker.update({ x: (i % 500) * 20, y: 0, width: 15, height: 15 });
    }
  }

  assert.equal(lru.size, 1024);
  assert.equal(blockedRequests, 90_000); // 10 tenants * 1,000 allowed = 10,000 allowed, 90,000 throttled
  return { lruSize: lru.size, throttled: blockedRequests };
});

// 2. 250,000 Telemetry samples -> LockFreeRingBuffer drop-oldest + HdrHistogram + Cardinality Guard
await runOverload("250k Telemetry RingBuffer + HdrHistogram + Cardinality Explosion", () => {
  const rb = new LockFreeRingBuffer(4096);
  const hdr = new HdrHistogram(100_000);
  const mc = new MetricsCollector();
  mc.defineMetric({
    name: "overload.latency_us",
    type: "HISTOGRAM",
    unit: "us",
    allowedLabelKeys: ["channel"],
    maxSeriesPerMetric: 8
  });

  for (let i = 0; i < 250_000; i++) {
    const v = (i % 5000) + 1;
    rb.push(v, i, i & 0xff);
    hdr.record(v);
    if (i < 50_000) {
      mc.recordHistogram("overload.latency_us", v, { channel: `ch-${i % 100}` });
    }
  }

  assert.equal(rb.size, 4096);
  assert.equal(rb.droppedSamplesCount, 250_000 - 4096);
  const snap = hdr.snapshot();
  assert.equal(snap.count, 250_000);
  const metricPoints = mc.collectSnapshot(new ManualClock(2000));
  assert.equal(metricPoints.length, 9); // 8 maxSeries + 1 overflow="true"
  return { droppedSamples: rb.droppedSamplesCount, p99Us: snap.p99, seriesCappedAt: metricPoints.length };
});

// 3. 10,000 Mux18B frames across 16 DWRR channels + Backpressure + Queue Overflow + Stream Reassembly
await runOverload("10k Mux18B Frames (16 DWRR Channels + Backpressure + StreamAccumulator)", () => {
  const sched = new MultiplexedChannelScheduler({
    maxFrameBytes: 518,
    baseQuantumBytes: 500,
    maxQueuedBytesPerChannel: 262_144
  });
  for (let ch = 1; ch <= 16; ch++) {
    sched.registerChannel({
      channelId: ch,
      priority: ((ch - 1) % 4),
      weight: (ch % 3) + 1,
      initialSendCredits: 10_000_000
    });
  }

  const acc = new StreamFrameAccumulator(1024);
  const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 2_097_152 });
  const payload = new Uint8Array(600).fill(0xab); // 2 fragments per message (500 + 100)

  for (let i = 0; i < 5000; i++) {
    const ch = (i % 16) + 1;
    assert.equal(sched.enqueue(ch, payload).ok, true);
  }

  let emittedFrames = 0;
  let reassembledMsgs = 0;
  while (true) {
    const f = sched.nextFrame();
    assert.equal(f.ok, true);
    if (!f.ok || f.value === null) break;
    emittedFrames++;
    const parsed = acc.push(f.value);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      for (const frame of parsed.value) {
        const msg = reasm.ingest(frame);
        assert.equal(msg.ok, true);
        if (msg.ok && msg.value !== null) reassembledMsgs++;
      }
    }
  }

  assert.equal(emittedFrames, 10_000);
  assert.equal(reassembledMsgs, 5_000);
  assert.equal(reasm.currentInFlightBytes, 0);
  return { emittedFrames, reassembledMsgs };
});

// 4. 20,000 PatternIndex rules + 10,000 Graph Edges
await runOverload("20k PatternIndex Rules + 10k Relation Graph Edges", () => {
  const idx = new PatternIndex(":");
  for (let i = 0; i < 20_000; i++) {
    idx.add(`org${i % 100}:svc${i % 20}:*`, `role-${i}`);
  }
  const hits = idx.match("org42:svc2:write");
  assert.equal(hits.length, 200);

  const edges = [];
  for (let i = 0; i < 10_000; i++) {
    edges.push({
      id: `e-${i}`,
      fromId: `node-${i}`,
      toId: `node-${i + 1}`,
      kind: "link",
      metadata: { w: i % 10 }
    });
  }
  const dups = findDuplicateEdges(edges);
  assert.equal(dups.length, 0);

  // Bounded depth check on 10k-node chain
  const graphRes = validateRelationGraph("node-0", edges, { tenantId: "t1", correlationId: "c1" }, { maxDepth: 64 });
  assert.equal(graphRes.ok === false && graphRes.error.code === "MAX_DEPTH_EXCEEDED", true);
  return { patternHits: hits.length, edgesChecked: edges.length };
});

// 5. 1,000 Dual-Signed Audit Entries (SHA-256 Chain + HMAC + Ed25519) + Full verifyChain
await runOverload("1,000 ImmutableAuditLedger Dual-Sig Append + Full Chain Verify", async () => {
  const ed = await generateEd25519KeyPair();
  assert.equal(ed.ok, true);
  if (!ed.ok) throw new Error("Ed25519 keygen failed");

  const signer = new AuditDualSigner({
    hmacKey: { keyId: "ov-k", version: 1, secret: new TextEncoder().encode("overload-audit-secret-32bytes!!!") },
    ed25519: { keyId: "ov-ed", version: 1, keyPair: ed.value }
  });
  const ledger = new ImmutableAuditLedger(signer, {
    clock: new ManualClock(1_700_000_000_000),
    maxInMemoryEntries: 1000
  });
  const ctx = { tenantId: "t-ov", correlationId: "c-ov" };

  for (let i = 0; i < 1000; i++) {
    const res = await ledger.append({ action: "overload:tx", payload: { i, token: "secret-val" } }, ctx);
    assert.equal(res.ok, true);
  }
  const rep = await ledger.verifyChain(ctx);
  assert.equal(rep.valid === true && rep.verifiedCount === 1000, true);
  return { verifiedEntries: rep.verifiedCount };
});

if (gcFn) gcFn();
const heapEndKb = Number((process.memoryUsage().heapUsed / 1024).toFixed(2));
const heapDeltaKb = Number((heapEndKb - heapStartKb).toFixed(2));

const report = {
  timestamp: new Date().toISOString(),
  gcExposed: Boolean(gcFn),
  heapStartKb,
  heapEndKb,
  heapDeltaKb,
  scenarios: reportItems
};

const reportPath = path.resolve(".antigravity/test_reports/overload_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Overload & Saturation: ${reportItems.length}/${reportItems.length} passed | heapDeltaKb=${heapDeltaKb} (gcExposed=${Boolean(gcFn)})`);
for (const s of reportItems) {
  console.log(`  - ${s.name}: ${s.ms}ms | ${JSON.stringify(s.detail)}`);
}
