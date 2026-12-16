// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { CanonicalError, canonicalEquals, canonicalJson, redactObject } from "@lexsank/core-canonical";
import { generateEd25519KeyPair, LruTtlCache, signEd25519Hex, WebCryptoHmacService } from "@lexsank/core-crypto";
import { ok } from "@lexsank/core-kernel";
import { matchesPattern, PatternIndex } from "@lexsank/core-patterns";
import { SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { createIdGenerator, ManualClock } from "@lexsank/core-time";
import { AdaptiveTrustEvaluator, AesGcmCredentialVault } from "@lexsank/core-auth";
import {
  encodeMuxFrame,
  FrameReassembler,
  MultiplexedChannelScheduler,
  MUX_FRAME_VERSION,
  StreamFrameAccumulator
} from "@lexsank/core-transport";
import { HdrHistogram, LockFreeRingBuffer } from "@lexsank/core-telemetry";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";
import { createNodeSqliteExecutor, DatabaseOrchestrator, OutboxWorker } from "@lexsank/adapter-persistence";

const DURATION_MS = Number(process.env.SOAK_DURATION_MS ?? 600_000); // 10 minutes default
const WORKER_COUNT = Math.max(1, Number(process.env.SOAK_WORKERS ?? os.cpus().length));

if (isMainThread) {
  const startMs = Date.now();
  const progressPath = path.resolve(".antigravity/test_reports/soak_10m_progress.json");
  const finalPath = path.resolve(".antigravity/test_reports/soak_10m_final.json");
  fs.mkdirSync(path.dirname(finalPath), { recursive: true });

  console.log(`Starting 10-minute multi-core soak test: workers=${WORKER_COUNT}, durationMs=${DURATION_MS}`);

  const workerStats = new Map();
  const workers = [];

  for (let w = 0; w < WORKER_COUNT; w++) {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { workerId: w, durationMs: DURATION_MS }
    });
    worker.on("message", (msg) => {
      workerStats.set(msg.workerId, msg);
    });
    workers.push(
      new Promise((resolve, reject) => {
        worker.on("exit", (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Worker ${w} exited with code ${code}`));
        });
        worker.on("error", reject);
      })
    );
  }

  const snapshotTimer = setInterval(() => {
    const elapsedSec = Math.round((Date.now() - startMs) / 1000);
    const list = Array.from(workerStats.values());
    const totalOps = list.reduce((s, x) => s + (x.ops ?? 0), 0);
    const totalErrors = list.reduce((s, x) => s + (x.unexpectedErrors ?? 0), 0);
    const maxHeapMb = list.reduce((m, x) => Math.max(m, x.heapMb ?? 0), 0);
    fs.writeFileSync(
      progressPath,
      JSON.stringify({ elapsedSec, workers: WORKER_COUNT, totalOps, totalErrors, maxHeapMb }, null, 2)
    );
  }, 15_000);

  await Promise.all(workers);
  clearInterval(snapshotTimer);

  const list = Array.from(workerStats.values());
  const totalOps = list.reduce((s, x) => s + (x.ops ?? 0), 0);
  const totalErrors = list.reduce((s, x) => s + (x.unexpectedErrors ?? 0), 0);
  const totalBreakItBlocked = list.reduce((s, x) => s + (x.breakItBlocked ?? 0), 0);
  const maxHeapMb = Number(list.reduce((m, x) => Math.max(m, x.heapMb ?? 0), 0).toFixed(2));
  const avgP99Us = Math.round(list.reduce((s, x) => s + (x.p99Us ?? 0), 0) / Math.max(1, list.length));
  const elapsedMs = Date.now() - startMs;

  const summary = {
    timestamp: new Date().toISOString(),
    durationMs: elapsedMs,
    workers: WORKER_COUNT,
    totalOps,
    opsPerSec: Math.round((totalOps / elapsedMs) * 1000),
    totalBreakItBlocked,
    unexpectedErrors: totalErrors,
    maxWorkerHeapMb: maxHeapMb,
    avgP99Us
  };

  fs.writeFileSync(finalPath, JSON.stringify({ summary, workers: list }, null, 2));
  console.log(`10-Min Multi-Core Soak Complete: ${JSON.stringify(summary)}`);
  assert.equal(totalErrors, 0);
} else {
  const { workerId, durationMs } = workerData;
  const endAt = performance.now() + durationMs;
  const clock = new ManualClock(1_700_000_000_000);

  // Per-worker isolated state
  const cache = new LruTtlCache({ maxEntries: 1024, defaultTtlMs: 10_000, clock });
  const limiter = new SlidingWindowRateLimiter({ maxRequests: 500, windowMs: 1000, maxEntries: 1024, clock });
  const carta = new AdaptiveTrustEvaluator({ maxRevokedEntries: 1024, clock });
  const sched = new MultiplexedChannelScheduler({ maxFrameBytes: 530, baseQuantumBytes: 1024, maxQueuedBytesPerChannel: 2_097_152 });
  for (let ch = 1; ch <= 8; ch++) sched.registerChannel({ channelId: ch, priority: ((ch - 1) % 4), initialSendCredits: 2_000_000_000 });
  const acc = new StreamFrameAccumulator(2048);
  const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 2_097_152, maxPartialMessages: 512, clock });
  const ring = new LockFreeRingBuffer(4096);
  const hist = new HdrHistogram(1_000_000);

  const patIdx = new PatternIndex(":");
  for (let i = 0; i < 200; i++) patIdx.add(`org${i % 20}:svc${i % 7}:*`, `r-${i}`);

  const vault = new AesGcmCredentialVault({ clock });
  const aesKey = new Uint8Array(32).fill((workerId % 200) + 1);
  const ed = await generateEd25519KeyPair();
  const edPair = ed.ok ? ed.value : undefined;
  const hmacSvc = new WebCryptoHmacService({ clock });
  const hmacKey = { keyId: `wk-${workerId}`, version: 1, secret: aesKey };

  // Local in-memory SQLite per worker for DB contention & Outbox testing
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = createNodeSqliteExecutor(db);
  const orch = new DatabaseOrchestrator(exec, clock, createIdGenerator(clock));
  await orch.initialize([
    {
      version: 1,
      name: "soak_tbl",
      statementsByDialect: {
        sqlite: ["CREATE TABLE soak_items (id TEXT PRIMARY KEY, val INTEGER NOT NULL)"],
        postgres: [],
        mysql: []
      }
    }
  ]);

  const payloadSmall = new Uint8Array(64).fill(7);
  const payloadBig = new Uint8Array(1024).fill(9);
  let deepObj = { leaf: 1 };
  for (let d = 0; d < 200; d++) deepObj = { n: deepObj }; // > MAX_CANONICAL_DEPTH (128)

  let ops = 0;
  let unexpectedErrors = 0;
  let breakItBlocked = 0;
  let lastReport = performance.now();

  while (performance.now() < endAt) {
    const t0 = performance.now();
    // Rotate phase every 60 seconds: 0=Light/Mux, 1=Heavy/Crypto, 2=BreakIt/Corrupt, 3=SQLite+Outbox, 4=Telemetry/Patterns
    const phase = Math.floor((durationMs - (endAt - performance.now())) / 60_000) % 5;
    const ctx = { tenantId: `t-${workerId}`, correlationId: `c-${ops}` };

    try {
      if (phase === 0) {
        for (let k = 0; k < 25; k++) {
          sched.enqueue((k % 8) + 1, payloadSmall);
          const f = sched.nextFrame();
          if (f.ok && f.value) {
            const p = acc.push(f.value);
            if (p.ok) for (const fr of p.value) reasm.ingest(fr);
          }
          cache.set(`k-${ops & 2047}`, ops);
          limiter.consume(`ip-${ops & 31}`);
        }
      } else if (phase === 1) {
        sched.enqueue(3, payloadBig);
        while (true) {
          const f = sched.nextFrame();
          if (!f.ok || f.value === null) break;
          reasm.ingest(f.value);
        }
        const enc = await vault.encrypt("k1", aesKey, `s-${ops}`, ctx);
        if (enc.ok) await vault.decrypt(aesKey, enc.value, ctx);
        if (edPair) await signEd25519Hex(edPair.privateKey, `msg-${ops}`, ctx);
      } else if (phase === 2) {
        // Break-It & corrupt inputs
        try {
          canonicalJson(deepObj);
        } catch (e) {
          if (e instanceof CanonicalError && e.code === "MAX_DEPTH_EXCEEDED") breakItBlocked++;
          else unexpectedErrors++;
        }
        if (canonicalEquals(deepObj, deepObj) === false) breakItBlocked++;
        const red = redactObject({ __proto__: { x: 1 }, msg: "Bearer secret999", err: new Error("fail") });
        if (red.msg === "Bearer [REDACTED]") breakItBlocked++;
        const badMux = encodeMuxFrame({
          header: { version: MUX_FRAME_VERSION, flags: 0, channelId: 9, messageId: (ops & 0xffff), fragmentIndex: 3, payloadLength: 1, priority: 2 },
          payload: new Uint8Array([1])
        });
        if (badMux.ok && !reasm.ingest(badMux.value).ok) breakItBlocked++;
      } else if (phase === 3) {
        const res = await orch.runIdempotentCommand(ctx, {
          idempotencyKey: `sk-${ops}`,
          ttlMs: 30_000,
          execute: async (uow) => {
            await uow.tx.execute("INSERT OR REPLACE INTO soak_items (id, val) VALUES (?, ?)", [`id-${ops & 511}`, ops]);
            await uow.emitEvent("soak:ev", { ops, token: "hide" });
            return ok(ops);
          }
        });
        if (!res.ok) unexpectedErrors++;
        if ((ops & 31) === 0) {
          const w = new OutboxWorker(exec, { async publish() { return ok(undefined); } }, clock, hmacSvc, { signingKey: hmacKey, batchSize: 50 });
          await w.processOnce(ctx);
          clock.advanceBy(40_000);
          await orch.runMaintenance(1000);
        }
      } else {
        for (let k = 0; k < 50; k++) {
          ring.push((ops + k) % 4096, clock.nowMs(), k);
          hist.record((ops + k) % 4096);
          patIdx.match(`org${k % 20}:svc${k % 7}:read`);
          matchesPattern("a:**:*:end", "a:b:c:d:end");
          carta.evaluateTrustScore({ sessionId: `s-${k}`, burstRequestsPerMin: 200 }, ctx);
        }
        ring.drain(() => {}, 2048);
      }

      clock.advanceBy(10);
      if ((ops & 255) === 0) {
        cache.pruneExpired();
        limiter.pruneExpired();
        reasm.pruneExpired();
      }
      ops++;
    } catch {
      unexpectedErrors++;
    }

    const us = Math.max(1, Math.round((performance.now() - t0) * 1000));
    hist.record(us);

    if (performance.now() - lastReport > 10_000) {
      lastReport = performance.now();
      parentPort?.postMessage({
        workerId,
        ops,
        unexpectedErrors,
        breakItBlocked,
        heapMb: Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2)),
        p99Us: hist.snapshot().p99
      });
    }
  }

  parentPort?.postMessage({
    workerId,
    ops,
    unexpectedErrors,
    breakItBlocked,
    heapMb: Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2)),
    p99Us: hist.snapshot().p99
  });
}
