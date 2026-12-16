// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { generateEd25519KeyPair, WebCryptoHmacService } from "@lexsank/core-crypto";
import { ok } from "@lexsank/core-kernel";
import { createIdGenerator, ManualClock } from "@lexsank/core-time";
import { AesGcmCredentialVault } from "@lexsank/core-auth";
import {
  FrameReassembler,
  MultiplexedChannelScheduler,
  StreamFrameAccumulator
} from "@lexsank/core-transport";
import { HdrHistogram, LockFreeRingBuffer } from "@lexsank/core-telemetry";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";
import {
  checkPersistenceHealth,
  createNodeSqliteExecutor,
  DatabaseOrchestrator,
  OutboxWorker
} from "@lexsank/adapter-persistence";

const gcFn = globalThis.gc;
if (gcFn) gcFn();
const heapStartKb = Number((process.memoryUsage().heapUsed / 1024).toFixed(2));

const stages = [];
async function stage(name, fn) {
  const t0 = performance.now();
  const detail = await fn();
  const ms = Number((performance.now() - t0).toFixed(2));
  stages.push({ name, ms, ok: true, detail });
}

// 1. 1,000,000 Telemetry Samples (LockFreeRingBuffer + HdrHistogram)
await stage("1,000,000 Telemetry Samples (LockFreeRingBuffer + HdrHistogram)", () => {
  const rb = new LockFreeRingBuffer(8192);
  const hdr = new HdrHistogram(100_000);
  let drainedTotal = 0;

  for (let i = 0; i < 1_000_000; i++) {
    const v = (i % 4096) + 1;
    rb.push(v, i, i & 0xff);
    hdr.record(v);
    if ((i & 0x3fff) === 0x3fff) {
      drainedTotal += rb.drain(() => {}, 4096);
    }
  }
  drainedTotal += rb.drain(() => {}, 8192);

  const snap = hdr.snapshot();
  assert.equal(snap.count, 1_000_000);
  return { samples: snap.count, drainedTotal, dropped: rb.droppedSamplesCount, p99: snap.p99 };
});

// 2. ~50 MiB Multiplexed Transport (50,000 msgs x 1 KiB across 32 DWRR channels)
await stage("50 MiB Multiplexed Transport (50,000 msgs, 32 DWRR channels, 100k+ frames)", () => {
  const sched = new MultiplexedChannelScheduler({
    maxFrameBytes: 530, // 512B payload + 18B header -> 2 fragments per 1 KiB msg
    baseQuantumBytes: 1024,
    maxQueuedBytesPerChannel: 8_388_608
  });

  for (let ch = 1; ch <= 32; ch++) {
    sched.registerChannel({
      channelId: ch,
      priority: ((ch - 1) % 4),
      weight: (ch % 4) + 1,
      initialSendCredits: 100_000_000
    });
  }

  const acc = new StreamFrameAccumulator(2048);
  const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 8_388_608 });
  const msgPayload = new Uint8Array(1024).fill(0x5a);

  let totalFrames = 0;
  let totalReassembled = 0;

  // Pump in 10 waves of 5,000 messages (5 MiB per wave -> 50 MiB total)
  for (let wave = 0; wave < 10; wave++) {
    for (let i = 0; i < 5000; i++) {
      const ch = (i % 32) + 1;
      assert.equal(sched.enqueue(ch, msgPayload).ok, true);
    }

    while (true) {
      const f = sched.nextFrame();
      assert.equal(f.ok, true);
      if (!f.ok || f.value === null) break;
      totalFrames++;

      // Irregular TCP-like split: 13 bytes + rest
      const splitAt = Math.min(13, f.value.byteLength);
      const p1 = acc.push(f.value.subarray(0, splitAt));
      const p2 = acc.push(f.value.subarray(splitAt));
      assert.equal(p1.ok && p2.ok, true);

      if (p1.ok) {
        for (const fr of p1.value) {
          const r = reasm.ingest(fr);
          if (r.ok && r.value !== null) totalReassembled++;
        }
      }
      if (p2.ok) {
        for (const fr of p2.value) {
          const r = reasm.ingest(fr);
          if (r.ok && r.value !== null) totalReassembled++;
        }
      }
    }
  }

  assert.equal(totalReassembled, 50_000);
  assert.equal(totalFrames, 100_000);
  assert.equal(reasm.currentInFlightBytes, 0);
  return { totalMiB: Number(((50_000 * 1024) / (1024 * 1024)).toFixed(2)), totalFrames, totalReassembled };
});

// 3. Heavy SQLite Persistence + 5,000 Idempotent Commands + 5,000 HMAC Outbox Deliveries
await stage("5,000 Transactional DB Commands + 5,000 Outbox HMAC Deliveries (SQLite)", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const clock = new ManualClock(1_700_000_000_000);
  const exec = createNodeSqliteExecutor(db);
  const orch = new DatabaseOrchestrator(exec, clock, createIdGenerator(clock));

  await orch.initialize([
    {
      version: 1,
      name: "heavy_ledger",
      statementsByDialect: {
        sqlite: ["CREATE TABLE heavy_events (tenant_id TEXT NOT NULL, id TEXT PRIMARY KEY, amount INTEGER NOT NULL)"],
        postgres: [],
        mysql: []
      }
    }
  ]);

  const TOTAL_CMDS = 5000;
  for (let i = 0; i < TOTAL_CMDS; i++) {
    const tenantId = `t-${i % 20}`;
    const ctx = { tenantId, correlationId: `hc-${i}` };
    const res = await orch.runIdempotentCommand(ctx, {
      idempotencyKey: `heavy-cmd-${i}`,
      ttlMs: 120_000,
      execute: async (uow) => {
        await uow.tx.execute("INSERT INTO heavy_events (tenant_id, id, amount) VALUES (?, ?, ?)", [tenantId, `ev-${i}`, i]);
        await uow.emitEvent("heavy:tx", { i, secret: "redacted" });
        return ok({ i });
      }
    });
    assert.equal(res.ok && res.value.replayed === false, true);
  }

  const hmac = new WebCryptoHmacService({ clock });
  const whKey = { keyId: "hk-1", version: 1, secret: new TextEncoder().encode("heavy-outbox-secret-32bytes!!!!!") };
  let delivered = 0;
  const worker = new OutboxWorker(
    exec,
    {
      async publish(_rec, sig) {
        assert.ok(sig && sig.length === 64);
        delivered++;
        return ok(undefined);
      }
    },
    clock,
    hmac,
    { signingKey: whKey, batchSize: 200 }
  );

  for (let b = 0; b < 25; b++) {
    const batch = await worker.processOnce({ tenantId: "t-0", correlationId: `hw-${b}` });
    assert.equal(batch.ok && batch.value.delivered === 200, true);
  }
  assert.equal(delivered, TOTAL_CMDS);

  clock.advanceBy(200_000);
  const maint = await orch.runMaintenance(1000);
  assert.equal(maint.ok && maint.value.prunedIdempotencyRows === TOTAL_CMDS && maint.value.prunedOutboxRows === TOTAL_CMDS, true);

  const health = await checkPersistenceHealth(exec, clock);
  assert.equal(health.ok && health.value.healthy && health.value.outboxCounts.pending === 0, true);
  return { commands: TOTAL_CMDS, outboxDelivered: delivered, pruned: TOTAL_CMDS * 2 };
});

// 4. Heavy Crypto & Audit Chain (5,000 AES-GCM + 2,500 Dual-Sig Audit Entries)
await stage("5,000 AES-GCM Encrypt/Decrypt + 2,500 AuditLedger Dual-Sig (HMAC + Ed25519)", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const vault = new AesGcmCredentialVault({ clock });
  const aesKey = new Uint8Array(32).fill(21);
  const ctx = { tenantId: "t-crypto", correlationId: "c-heavy" };

  for (let i = 0; i < 5000; i++) {
    const enc = await vault.encrypt("k1", aesKey, `payload-${i}`, ctx);
    assert.equal(enc.ok, true);
    if (enc.ok) {
      const dec = await vault.decrypt(aesKey, enc.value, ctx);
      assert.equal(dec.ok && dec.value === `payload-${i}`, true);
    }
  }

  const ed = await generateEd25519KeyPair();
  assert.equal(ed.ok, true);
  if (!ed.ok) throw new Error("Ed25519 failed");
  const ledger = new ImmutableAuditLedger(
    new AuditDualSigner({
      hmacKey: { keyId: "hk", version: 1, secret: aesKey },
      ed25519: { keyId: "edk", version: 1, keyPair: ed.value }
    }),
    { clock, maxInMemoryEntries: 2500 }
  );

  for (let i = 0; i < 2500; i++) {
    const r = await ledger.append({ action: "heavy:audit", payload: { i } }, ctx);
    assert.equal(r.ok, true);
  }
  const rep = await ledger.verifyChain(ctx);
  assert.equal(rep.valid === true && rep.verifiedCount === 2500, true);
  return { aesRoundtrips: 5000, auditVerified: rep.verifiedCount };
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
  stages
};

const reportPath = path.resolve(".antigravity/test_reports/heavy_load_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Heavy Load Suite: ${stages.length}/${stages.length} passed | heapDeltaKb=${heapDeltaKb} (gcExposed=${Boolean(gcFn)})`);
for (const s of stages) {
  console.log(`  - ${s.name}: ${s.ms}ms | ${JSON.stringify(s.detail)}`);
}
