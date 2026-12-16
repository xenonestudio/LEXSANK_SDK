// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { CanonicalError, canonicalEquals, canonicalJson } from "@lexsank/core-canonical";
import { generateEd25519KeyPair, signEd25519Hex } from "@lexsank/core-crypto";
import { matchesPattern, PatternIndex } from "@lexsank/core-patterns";
import {
  encodeMuxFrame,
  FrameReassembler,
  MUX_FRAME_VERSION
} from "@lexsank/core-transport";
import { OtlpBatchExporter } from "@lexsank/core-telemetry";

const gcFn = globalThis.gc;
const probes = [];

async function probe(name, fn) {
  if (gcFn) gcFn();
  const heapBefore = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  try {
    const res = await fn();
    const ms = Number((performance.now() - t0).toFixed(2));
    if (gcFn) gcFn();
    const heapDeltaKb = Number(((process.memoryUsage().heapUsed - heapBefore) / 1024).toFixed(2));
    probes.push({ name, survived: true, ms, heapDeltaKb, res });
  } catch (e) {
    const ms = Number((performance.now() - t0).toFixed(2));
    probes.push({
      name,
      survived: false,
      ms,
      error: e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    });
  }
}

// Probe 1A: Deeply nested object (15,000 levels) in canonicalJson -> MUST throw typed CanonicalError, NOT RangeError
await probe("1A. canonicalJson 15,000-level deep object (Stack Overflow guard)", () => {
  let obj = { leaf: 1 };
  for (let i = 0; i < 15_000; i++) obj = { n: obj };
  let caught;
  try {
    canonicalJson(obj);
  } catch (e) {
    caught = e;
  }
  assert.equal(caught instanceof CanonicalError && caught.code === "MAX_DEPTH_EXCEEDED", true);
  return { blockedWith: caught.code };
});

// Probe 1B: Deeply nested object (15,000 levels) in canonicalEquals -> MUST return false safely, NOT RangeError
await probe("1B. canonicalEquals 15,000-level deep object (Stack Overflow guard)", () => {
  let a = { leaf: 1 };
  let b = { leaf: 1 };
  for (let i = 0; i < 15_000; i++) {
    a = { n: a };
    b = { n: b };
  }
  const eq = canonicalEquals(a, b);
  assert.equal(eq, false);
  return { equal: eq };
});

// Probe 2: FrameReassembler 50,000 x 1-byte partial messages (metadata amplification + O(N) pruneExpired lag)
await probe("2. FrameReassembler 50,000 x 1-byte distinct partials (Memory & CPU lag probe)", () => {
  const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 4_194_304 });
  let accepted = 0;
  let rejected = 0;
  const payload = new Uint8Array([0x41]);
  for (let i = 0; i < 50_000; i++) {
    const ch = (i % 250) + 1;
    const msgId = Math.floor(i / 250) + 1;
    const f = encodeMuxFrame({
      header: {
        version: MUX_FRAME_VERSION,
        flags: 0, // NO FIN -> stays in-flight!
        channelId: ch,
        messageId: msgId,
        fragmentIndex: 0,
        payloadLength: 1,
        priority: 2
      },
      payload
    });
    if (f.ok) {
      const r = reasm.ingest(f.value);
      if (r.ok) accepted++;
      else rejected++;
    }
  }
  return { accepted, rejected, inFlightBytes: reasm.currentInFlightBytes };
});

// Probe 3A: matchesPattern with 80 interleaved *:** and 300-segment target
await probe("3A. matchesPattern 80 interleaved *:** on 300-segment target", () => {
  const pat = Array.from({ length: 40 }, () => "*:**").join(":") + ":end";
  const target = Array.from({ length: 300 }, () => "seg").join(":") + ":miss";
  return { matched: matchesPattern(pat, target) };
});

// Probe 3B: PatternIndex with 500 interleaved wildcard rules + 300-segment target
await probe("3B. PatternIndex 500 interleaved *:** rules on 300-segment target", () => {
  const idx = new PatternIndex(":");
  for (let i = 0; i < 500; i++) {
    idx.add(`r${i % 10}:*:**:*:**:end`, `val-${i}`);
  }
  const target = Array.from({ length: 300 }, (_, i) => `r${i % 10}`).join(":") + ":miss";
  return { hits: idx.match(target).length };
});

// Probe 4: 5,000 unthrottled concurrent WebCrypto Ed25519 signs
await probe("4. 5,000 concurrent Promise.all Ed25519 signs (Threadpool saturation probe)", async () => {
  const kp = await generateEd25519KeyPair();
  if (!kp.ok) throw kp.error;
  const tasks = [];
  for (let i = 0; i < 5000; i++) {
    tasks.push(signEd25519Hex(kp.value.privateKey, `msg-${i}`));
  }
  const out = await Promise.all(tasks);
  return { signed: out.filter((r) => r.ok).length };
});

// Probe 5: OtlpBatchExporter 1,024 x 32 KiB logs (~32 MiB queue amplification)
await probe("5. OtlpBatchExporter 1,024 x 32 KiB logs (Queue byte amplification probe)", () => {
  const exp = new OtlpBatchExporter({ async send() { return { ok: true, statusCode: 200 }; } }, { tenantId: "t1", maxQueueSize: 1024 });
  const bigBody = "A".repeat(32_768);
  for (let i = 0; i < 1024; i++) {
    exp.enqueueLog({
      timestampMs: 1000 + i,
      tenantId: "t1",
      correlationId: `c-${i}`,
      severity: "INFO",
      body: bigBody,
      attributes: {}
    });
  }
  assert.ok(exp.currentLogQueueLength < 200); // 4 MiB byte cap prevents 32 MiB amplification
  return { queued: exp.currentLogQueueLength };
});

const reportPath = path.resolve(".antigravity/test_reports/break_it_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), probes }, null, 2));

console.log(`Break-It Probes Summary:`);
for (const p of probes) {
  console.log(`  - ${p.name}: survived=${p.survived} | ${p.ms}ms | heapDelta=${p.heapDeltaKb ?? "N/A"}KB | ${p.error ?? JSON.stringify(p.res)}`);
}
