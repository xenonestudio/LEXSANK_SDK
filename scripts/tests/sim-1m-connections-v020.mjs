// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { redactObject } from "@lexsank/core-canonical";
import { LruTtlCache } from "@lexsank/core-crypto";
import { InMemoryIdempotencyStore, SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { ManualClock } from "@lexsank/core-time";
import { AdaptiveTrustEvaluator, SessionVerifier } from "@lexsank/core-auth";
import {
  decodeMuxFrame,
  encodeMuxFrame,
  FrameReassembler,
  MultiplexedChannelScheduler,
  MUX_FLAG_FIN,
  MUX_FRAME_VERSION
} from "@lexsank/core-transport";
import { HdrHistogram, LockFreeRingBuffer } from "@lexsank/core-telemetry";

const TOTAL_CONNECTIONS = 1_000_000;
const gcFn = globalThis.gc;
if (gcFn) gcFn();
const heapStartKb = Number((process.memoryUsage().heapUsed / 1024).toFixed(2));

// Fast deterministic PRNG (xorshift32)
let rngState = 0x1337beef;
function nextRand() {
  let x = rngState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rngState = x >>> 0;
  return rngState / 0x100000000;
}

const clock = new ManualClock(1_700_000_000_000);
const sessionCache = new LruTtlCache({ maxEntries: 4096, defaultTtlMs: 30_000, clock });
const idemStore = new InMemoryIdempotencyStore({ maxEntries: 4096, defaultTtlMs: 10_000, clock });
const rateLimiter = new SlidingWindowRateLimiter({ maxRequests: 50, windowMs: 1000, maxEntries: 4096, clock });
const verifier = new SessionVerifier(clock);
const carta = new AdaptiveTrustEvaluator({ maxRevokedEntries: 4096, clock });

const sched = new MultiplexedChannelScheduler({
  maxFrameBytes: 530,
  baseQuantumBytes: 1024,
  maxQueuedBytesPerChannel: 4_194_304
});
for (let ch = 1; ch <= 16; ch++) {
  sched.registerChannel({
    channelId: ch,
    priority: ((ch - 1) % 4),
    weight: (ch % 3) + 1,
    initialSendCredits: 2_000_000_000
  });
}

const reasm = new FrameReassembler({ maxReassemblyBufferBytes: 4_194_304, reassemblyTtlMs: 5000, clock });
const ring = new LockFreeRingBuffer(8192);
const latencyHist = new HdrHistogram(100_000);

const lightPayload = new Uint8Array(64).fill(1);
const heavyPayload = new Uint8Array(1536).fill(2); // 3 fragments (512 + 512 + 512)
const validFp = "a".repeat(64);
const badFp = "b".repeat(64);
const corruptMagicFrame = new Uint8Array([0x00, 0x00, 1, 1, 0, 1, 0, 1, 0, 0, 0, 4, 2, 0, 0, 0, 0, 0, 1, 2, 3, 4]);

const stats = {
  totalConnections: 0,
  lightOk: 0,
  heavyOk: 0,
  obsessiveThrottled: 0,
  idempotentReplays: 0,
  cartaRevoked: 0,
  humanErrorsRejected: 0,
  corruptFramesRejected: 0,
  abortedRejected: 0,
  framesEmitted: 0,
  messagesReassembled: 0
};

const abortedController = new AbortController();
abortedController.abort();

const tStart = performance.now();

for (let i = 0; i < TOTAL_CONNECTIONS; i++) {
  const t0 = performance.now();
  stats.totalConnections++;

  // Advance simulated clock every 2,500 connections so TTLs, rate windows & Hdr buckets exercise naturally
  if ((i & 2047) === 2047) {
    clock.advanceBy(100);
    if ((i & 16383) === 16383) {
      sessionCache.pruneExpired();
      idemStore.pruneExpired();
      rateLimiter.pruneExpired();
      reasm.pruneExpired();
      ring.drain(() => {}, 4096);
    }
  }

  const r = nextRand();
  const tenantId = `t-${i & 31}`;
  const userSlot = i & 1023;
  const ctx = { tenantId, correlationId: `c-${i}` };

  if (r < 0.70) {
    // 70% LIGHT LOAD: valid session + CARTA allow + 64B Mux frame
    const sess = { sessionId: `s-${userSlot}`, fingerprintHex: validFp, expiresAtMs: clock.nowMs() + 10_000 };
    const vRes = verifier.verify(sess, validFp, ctx);
    assert.equal(vRes.ok, true);
    sessionCache.set(`s-${userSlot}`, true);
    const ch = (i & 15) + 1;
    sched.enqueue(ch, lightPayload);
    const f = sched.nextFrame();
    if (f.ok && f.value) {
      stats.framesEmitted++;
      const msg = reasm.ingest(f.value);
      if (msg.ok && msg.value) stats.messagesReassembled++;
    }
    stats.lightOk++;
  } else if (r < 0.85) {
    // 15% HEAVY LOAD: 1.5 KiB multi-fragment message + sanitization of noisy metadata
    redactObject({ note: "Bearer tok123", __proto__: { x: 1 }, user: `u-${userSlot}` });
    const ch = (i & 15) + 1;
    sched.enqueue(ch, heavyPayload);
    for (let k = 0; k < 3; k++) {
      const f = sched.nextFrame();
      if (f.ok && f.value) {
        stats.framesEmitted++;
        const msg = reasm.ingest(f.value);
        if (msg.ok && msg.value) stats.messagesReassembled++;
      }
    }
    stats.heavyOk++;
  } else if (r < 0.95) {
    // 10% OBSESSIVE / FREQUENT INTERACTIONS: double-clicks, spam bursts, anomalous velocity
    const hotKey = `obsess-${i & 15}`;
    if (idemStore.get(hotKey)) {
      stats.idempotentReplays++;
    } else {
      idemStore.set(hotKey, true);
    }

    const rl = rateLimiter.consume(`hot-ip-${i & 7}`);
    if (!rl.ok) {
      stats.obsessiveThrottled++;
    }

    const trust = carta.evaluateTrustScore(
      {
        sessionId: `obs-s-${i & 255}`,
        burstRequestsPerMin: 250,
        failedActionRatio: 0.6,
        deviceFingerprintShift: (i & 1) === 0
      },
      ctx
    );
    if (trust.ok && trust.value.decision === "revoke") {
      stats.cartaRevoked++;
    }
  } else {
    // 5% HUMAN ERRORS & FORCED FAULTS: typos, expired sessions, AbortSignal, corrupt frames
    const faultKind = i & 3;
    if (faultKind === 0) {
      // Typo in fingerprint
      const res = verifier.verify({ sessionId: `s-${userSlot}`, fingerprintHex: validFp, expiresAtMs: clock.nowMs() + 1000 }, badFp, ctx);
      assert.equal(res.ok, false);
      stats.humanErrorsRejected++;
    } else if (faultKind === 1) {
      // Expired session
      const res = verifier.verify({ sessionId: `s-${userSlot}`, fingerprintHex: validFp, expiresAtMs: clock.nowMs() - 1 }, validFp, ctx);
      assert.equal(res.ok, false);
      stats.humanErrorsRejected++;
    } else if (faultKind === 2) {
      // Cancelled AbortSignal mid-request
      const res = verifier.verify(
        { sessionId: `s-${userSlot}`, fingerprintHex: validFp, expiresAtMs: clock.nowMs() + 1000 },
        validFp,
        { ...ctx, signal: abortedController.signal }
      );
      assert.equal(res.ok, false);
      stats.abortedRejected++;
    } else {
      // Corrupt magic frame & out-of-order fragment
      const decBad = decodeMuxFrame(corruptMagicFrame);
      assert.equal(decBad.ok, false);
      const badOrder = encodeMuxFrame({
        header: { version: MUX_FRAME_VERSION, flags: MUX_FLAG_FIN, channelId: 9, messageId: 99, fragmentIndex: 5, payloadLength: 2, priority: 2 },
        payload: new Uint8Array([1, 2])
      });
      if (badOrder.ok) {
        const rej = reasm.ingest(badOrder.value);
        assert.equal(rej.ok, false);
      }
      stats.corruptFramesRejected++;
    }
  }

  const us = Math.max(1, Math.round((performance.now() - t0) * 1000));
  ring.push(us, clock.nowMs(), i & 0xff);
  latencyHist.record(us);
}

// Drain any remaining scheduled frames
while (true) {
  const f = sched.nextFrame();
  if (!f.ok || f.value === null) break;
  stats.framesEmitted++;
  const msg = reasm.ingest(f.value);
  if (msg.ok && msg.value) stats.messagesReassembled++;
}

const totalMs = Number((performance.now() - tStart).toFixed(2));
const connPerSec = Math.round((TOTAL_CONNECTIONS / totalMs) * 1000);
const snap = latencyHist.snapshot();

if (gcFn) gcFn();
const heapEndKb = Number((process.memoryUsage().heapUsed / 1024).toFixed(2));
const heapDeltaKb = Number((heapEndKb - heapStartKb).toFixed(2));

assert.equal(stats.totalConnections, TOTAL_CONNECTIONS);
assert.equal(reasm.currentInFlightBytes, 0);
assert.equal(({}).x, undefined);

const report = {
  timestamp: new Date().toISOString(),
  totalMs,
  connPerSec,
  gcExposed: Boolean(gcFn),
  heapStartKb,
  heapEndKb,
  heapDeltaKb,
  latencyUs: { p50: snap.p50, p95: snap.p95, p99: snap.p99, p999: snap.p999 },
  stats
};

const reportPath = path.resolve(".antigravity/test_reports/sim_1m_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(
  `1M Connections Simulation: ${stats.totalConnections.toLocaleString()} conns in ${totalMs}ms (${connPerSec.toLocaleString()} conn/s) | p50=${snap.p50}us p95=${snap.p95}us p99=${snap.p99}us | heapDeltaKb=${heapDeltaKb}`
);
console.log(`Stats: ${JSON.stringify(stats)}`);
