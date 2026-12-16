// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { generateEd25519KeyPair, LruTtlCache } from "@lexsank/core-crypto";
import { ManualClock } from "@lexsank/core-time";
import {
  FrameReassembler,
  MultiplexedChannelScheduler,
  StreamFrameAccumulator,
  WebCryptoFrameSigner
} from "@lexsank/core-transport";
import { HdrHistogram, LockFreeRingBuffer } from "@lexsank/core-telemetry";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";

function benchSync(name, iterations, fn) {
  // Warmup
  for (let i = 0; i < Math.min(200, Math.floor(iterations / 10)); i++) fn(i);

  const hist = new HdrHistogram(1_000_000); // microseconds (up to 1s)
  const tStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    fn(i);
    const us = Math.max(1, Math.round((performance.now() - t0) * 1000));
    hist.record(us);
  }
  const totalMs = performance.now() - tStart;
  const opsPerSec = Math.round((iterations / totalMs) * 1000);
  const snap = hist.snapshot();
  return {
    name,
    iterations,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSec,
    p50Us: snap.p50,
    p95Us: snap.p95,
    p99Us: snap.p99
  };
}

async function benchAsync(name, iterations, fn) {
  for (let i = 0; i < Math.min(50, Math.floor(iterations / 10)); i++) await fn(i);

  const hist = new HdrHistogram(1_000_000);
  const tStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await fn(i);
    const us = Math.max(1, Math.round((performance.now() - t0) * 1000));
    hist.record(us);
  }
  const totalMs = performance.now() - tStart;
  const opsPerSec = Math.round((iterations / totalMs) * 1000);
  const snap = hist.snapshot();
  return {
    name,
    iterations,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSec,
    p50Us: snap.p50,
    p95Us: snap.p95,
    p99Us: snap.p99
  };
}

const benchmarks = [];

// 1. Hot-path canonicalJson + redactObject (JWT/Bearer)
const sampleObj = {
  tenantId: "t1",
  user: { id: "u1", password: "secret", note: "Bearer token12345" },
  items: [1, 2, 3, { a: 1, b: 2 }]
};
benchmarks.push(
  benchSync("canonicalJson + redactObject (5,000 ops)", 5000, () => {
    canonicalJson(redactObject(sampleObj));
  })
);

// 2. MultiplexedChannelScheduler + StreamFrameAccumulator + FrameReassembler
const sched = new MultiplexedChannelScheduler({ maxFrameBytes: 518, baseQuantumBytes: 500 });
sched.registerChannel({ channelId: 1, priority: 1, initialSendCredits: 100_000_000 });
const acc = new StreamFrameAccumulator(1024);
const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 1_048_576 });
const payload256 = new Uint8Array(256).fill(42);

benchmarks.push(
  benchSync("Mux18B + StreamAccumulator + Reassembler (5,000 frames)", 5000, () => {
    sched.enqueue(1, payload256);
    const frame = sched.nextFrame();
    if (frame.ok && frame.value) {
      const parsed = acc.push(frame.value);
      if (parsed.ok) {
        for (const f of parsed.value) reasm.ingest(f);
      }
    }
  })
);

// 3. LockFreeRingBuffer + HdrHistogram hot-path
const rb = new LockFreeRingBuffer(4096);
const hdrHot = new HdrHistogram(65_536);
benchmarks.push(
  benchSync("LockFreeRingBuffer.push + HdrHistogram.record (50,000 ops)", 50_000, (i) => {
    const val = (i % 500) + 1;
    rb.push(val, 1000 + i, 1);
    hdrHot.record(val);
  })
);

// 4. WebCryptoFrameSigner cached HMAC-SHA256
const hmacKey = { keyId: "bench-k", version: 1, secret: new TextEncoder().encode("bench-hmac-secret-32bytes!!!!!!!") };
const frameSigner = new WebCryptoFrameSigner(() => hmacKey);
const rawRegion = new Uint8Array(128).fill(9);
benchmarks.push(
  await benchAsync("WebCryptoFrameSigner cached sign+verify (1,000 ops)", 1000, async () => {
    const sig = await frameSigner.sign(rawRegion, "bench-k", 1);
    const okVer = await frameSigner.verify(rawRegion, sig, "bench-k", 1);
    assert.equal(okVer, true);
  })
);

// 5. ImmutableAuditLedger (Hash Chain SHA-256 + Dual HMAC & Ed25519)
const ed = await generateEd25519KeyPair();
assert.equal(ed.ok, true);
if (ed.ok) {
  const dualSigner = new AuditDualSigner({
    hmacKey,
    ed25519: { keyId: "bench-ed", version: 1, keyPair: ed.value }
  });
  const ledger = new ImmutableAuditLedger(dualSigner, {
    clock: new ManualClock(1_700_000_000_000),
    maxInMemoryEntries: 500
  });
  const ctx = { tenantId: "t1", correlationId: "bench-c1" };
  benchmarks.push(
    await benchAsync("ImmutableAuditLedger append dual-sig (500 ops)", 500, async (i) => {
      const res = await ledger.append({ action: "bench:op", payload: { i } }, ctx);
      assert.equal(res.ok, true);
    })
  );
}

// 6. V8 GC Zero-Leak Soak Test (10,000 cycles)
const gcFn = globalThis.gc;
if (gcFn) gcFn();
const heapBeforeBytes = process.memoryUsage().heapUsed;

const soakClock = new ManualClock(1000);
const soakCache = new LruTtlCache({ maxEntries: 128, defaultTtlMs: 500, clock: soakClock });
const soakReasm = new FrameReassembler({ maxReassemblyBufferBytes: 65_536, reassemblyTtlMs: 500, clock: soakClock });

for (let i = 0; i < 10_000; i++) {
  soakClock.advanceBy(100);
  soakCache.set(`k-${i}`, { idx: i });
  if (i % 50 === 0) soakCache.pruneExpired();
  soakReasm.pruneExpired();
}

if (gcFn) gcFn();
const heapAfterBytes = process.memoryUsage().heapUsed;
const heapDeltaKb = Number(((heapAfterBytes - heapBeforeBytes) / 1024).toFixed(2));
const soakResult = {
  cycles: 10_000,
  gcExposed: Boolean(gcFn),
  heapBeforeKb: Number((heapBeforeBytes / 1024).toFixed(2)),
  heapAfterKb: Number((heapAfterBytes / 1024).toFixed(2)),
  heapDeltaKb
};

// With --expose-gc, bounded caches must not leak (> 2 MB delta would indicate a leak)
if (gcFn) {
  assert.ok(heapDeltaKb < 2048, `Memory leak detected: +${heapDeltaKb} KB`);
}

const report = {
  timestamp: new Date().toISOString(),
  nodeVersion: process.version,
  benchmarks,
  soakResult
};

const reportPath = path.resolve(".antigravity/test_reports/benchmark_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Benchmarks: ${benchmarks.length} suites completed | Soak 10k heapDeltaKb=${heapDeltaKb} (gcExposed=${Boolean(gcFn)})`);
for (const b of benchmarks) {
  console.log(`  - ${b.name}: ${b.opsPerSec} ops/s | p50=${b.p50Us}us p95=${b.p95Us}us p99=${b.p99Us}us`);
}
