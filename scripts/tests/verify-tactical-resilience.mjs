// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import {
  BftQuorumEngine,
  computeMissingDeltas,
  DdilOutboxQueue,
  HybridLogicalClock
} from "../../packages/level-1/core-p2p/dist/index.js";
import { TrafficShaper } from "../../packages/level-1/core-transport/dist/index.js";

class FakeClock {
  constructor(initialMs = 1_000_000) {
    this.ms = initialMs;
  }
  nowMs() {
    return this.ms;
  }
  nowIso() {
    return new Date(this.ms).toISOString();
  }
  advance(deltaMs) {
    this.ms += deltaMs;
  }
}

const ctx = {
  tenantId: "tenant-tactical",
  correlationId: "corr-tactical-1",
  actorId: "node-1"
};

let passed = 0;

function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
    })
    .catch((error) => {
      console.error(`FAIL [${name}]:`, error);
      process.exitCode = 1;
    });
}

// 1. DDIL Store-and-Forward & Delta Anti-Entropy
await runTest("DDIL outbox priority drain, TTL pruning, and delta anti-entropy", async () => {
  const clock = new FakeClock(10_000);
  const hlc = new HybridLogicalClock("node-a", clock);
  const outbox = new DdilOutboxQueue({ maxEntries: 10, clock });

  assert.equal(
    outbox.enqueue({
      id: "msg-low",
      priority: 1,
      byteSize: 100,
      ttlMs: 5_000,
      hlc: hlc.tick(),
      payload: new Uint8Array(100)
    }).ok,
    true
  );
  assert.equal(
    outbox.enqueue({
      id: "msg-critical",
      priority: 10,
      byteSize: 80,
      ttlMs: 5_000,
      hlc: hlc.tick(),
      payload: new Uint8Array(80)
    }).ok,
    true
  );
  assert.equal(
    outbox.enqueue({
      id: "msg-mid",
      priority: 5,
      byteSize: 50,
      ttlMs: 5_000,
      hlc: hlc.tick(),
      payload: new Uint8Array(50)
    }).ok,
    true
  );

  // Bandwidth cap = 130B -> drains msg-critical (80B) + msg-mid (50B), skips msg-low
  const batch = outbox.drainBatch(130);
  assert.deepEqual(
    batch.map((m) => m.id),
    ["msg-critical", "msg-mid"]
  );
  assert.equal(outbox.ack(["msg-critical", "msg-mid"]), 2);
  assert.equal(outbox.size(), 1);

  // Advance clock beyond TTL -> msg-low expires
  clock.advance(6_000);
  assert.equal(outbox.pruneExpired(), 1);
  assert.equal(outbox.size(), 0);

  // Delta anti-entropy
  const local = new Map([
    ["doc-1", 2],
    ["doc-2", 5]
  ]);
  const remote = new Map([
    ["doc-1", 3],
    ["doc-2", 5],
    ["doc-3", 1]
  ]);
  assert.deepEqual(computeMissingDeltas(local, remote), ["doc-1", "doc-3"]);
});

// 2. Selective BFT Quorum Engine + Byzantine Equivocation Detection
await runTest("Selective BFT quorum commit & Byzantine equivocation ban", async () => {
  const keys = new Map([
    ["v1", { keyId: "v1", version: 1, secret: new Uint8Array(32).fill(1) }],
    ["v2", { keyId: "v2", version: 1, secret: new Uint8Array(32).fill(2) }],
    ["v3", { keyId: "v3", version: 1, secret: new Uint8Array(32).fill(3) }],
    ["v4", { keyId: "v4", version: 1, secret: new Uint8Array(32).fill(4) }]
  ]);

  const bft = new BftQuorumEngine(["v1", "v2", "v3", "v4"], (id) => keys.get(id));
  assert.equal(bft.getQuorumRequired(), 3); // 2f+1 for n=4, f=1

  const proposalA = {
    tenantId: "tenant-tactical",
    view: 1,
    sequence: 1,
    proposalHash: "hash-valid-root-rotation",
    actionType: "KEY_ROTATION"
  };
  const proposalEvil = {
    ...proposalA,
    proposalHash: "hash-malicious-fork"
  };

  const vote1 = await bft.signVote("v1", proposalA, ctx);
  const vote2 = await bft.signVote("v2", proposalA, ctx);
  const vote4Good = await bft.signVote("v4", proposalA, ctx);
  const vote4Evil = await bft.signVote("v4", proposalEvil, ctx);
  assert.equal(vote1.ok && vote2.ok && vote4Good.ok && vote4Evil.ok, true);
  if (!vote1.ok || !vote2.ok || !vote4Good.ok || !vote4Evil.ok) return;

  const r1 = await bft.submitVote(vote1.value, ctx);
  assert.equal(r1.ok && r1.value.committed === false && r1.value.validVotes === 1, true);

  // v4 votes for proposalA, then equivocates with proposalEvil
  const r4a = await bft.submitVote(vote4Good.value, ctx);
  assert.equal(r4a.ok && r4a.value.validVotes === 2, true);

  const r4b = await bft.submitVote(vote4Evil.value, ctx);
  assert.equal(r4b.ok, false);
  if (!r4b.ok) assert.equal(r4b.error.code, "DOUBLE_SPEND_DETECTED");
  assert.deepEqual(bft.getEquivocators(), ["v4"]);

  // v2 votes for proposalA -> validVotes is 2 (v1 + v2, since v4's vote was purged!) -> not yet committed
  const r2 = await bft.submitVote(vote2.value, ctx);
  assert.equal(r2.ok && r2.value.committed === false && r2.value.validVotes === 2, true);

  // v3 honest vote reaches quorum 3 -> committed!
  const vote3 = await bft.signVote("v3", proposalA, ctx);
  assert.equal(vote3.ok, true);
  if (!vote3.ok) return;
  const r3 = await bft.submitVote(vote3.value, ctx);
  assert.equal(r3.ok && r3.value.committed === true && r3.value.validVotes === 3, true);
});

// 3. Opt-in Traffic Shaping ("standard" zero-overhead vs "padded" vs "constant-rate")
await runTest("TrafficShaper standard zero-overhead, padded roundtrip, and constant-rate chaff", async () => {
  const payload = new Uint8Array([1, 2, 3, 4, 5]);

  // Standard: zero copy / exact reference pass-through
  const standard = new TrafficShaper({ profile: "standard" });
  const stdOut = standard.shapePayload(payload);
  assert.equal(stdOut.ok && stdOut.value === payload, true);
  assert.equal(standard.shouldEmitSlot(), false);

  // Padded: fixed 256-byte frame hiding original payload length
  const padded = new TrafficShaper({ profile: "padded", fixedFrameBytes: 256 });
  const padOut = padded.shapePayload(payload);
  assert.equal(padOut.ok, true);
  if (!padOut.ok) return;
  assert.equal(padOut.value.byteLength, 256);

  const unpadded = padded.unshapePayload(padOut.value);
  assert.equal(unpadded.ok, true);
  if (unpadded.ok) {
    assert.deepEqual(Array.from(unpadded.value), [1, 2, 3, 4, 5]);
  }

  // Constant-rate: chaff frames & pull-based slot pacing
  const clock = new FakeClock(5_000);
  const constant = new TrafficShaper({ profile: "constant-rate", fixedFrameBytes: 128, slotIntervalMs: 50, clock });
  assert.equal(constant.shouldEmitSlot(), true);
  assert.equal(constant.shouldEmitSlot(), false);
  clock.advance(50);
  assert.equal(constant.shouldEmitSlot(), true);

  const chaff = constant.createChaffFrame();
  assert.equal(chaff.byteLength, 128);
  const decodedChaff = constant.unshapePayload(chaff);
  assert.equal(decodedChaff.ok && decodedChaff.value === null, true);
});

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}

console.log(`Tactical Resilience Tests: ${passed}/3 passed`);
