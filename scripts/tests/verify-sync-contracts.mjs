// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  checkExpectedRevision,
  compareVersionVectors,
  computeMutationPayloadHash,
  FencingTokenGuard,
  incrementVersionVector,
  mergeVersionVectors,
  resolveSyncConflict,
  SyncEngine
} from "../../packages/level-1/core-sync/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

const makeMut = async (overrides) => {
  const payload = overrides.payload ?? { v: 1 };
  return {
    mutationId: overrides.mutationId ?? "m1",
    tenantId: overrides.tenantId ?? "t1",
    streamId: overrides.streamId ?? "s1",
    entityKey: overrides.entityKey ?? "doc:1",
    idempotencyKey: overrides.idempotencyKey ?? "idem-1",
    expectedRevision: overrides.expectedRevision ?? 0,
    fencingToken: overrides.fencingToken ?? 1n,
    hlc: overrides.hlc ?? { physicalMs: 1_000, logical: 0, nodeId: "a" },
    versionVector: overrides.versionVector ?? { a: 1 },
    payload,
    payloadHashHex: overrides.payloadHashHex ?? (await computeMutationPayloadHash(payload))
  };
};

await test("VersionVector causality & ConflictResolver (LWW_HLC, EXPLICIT_REJECT, MERGE_REDUCER)", async () => {
  assert.equal(compareVersionVectors({ a: 1 }, { a: 1 }), "equal");
  assert.equal(compareVersionVectors({ a: 1 }, { a: 2 }), "before");
  assert.equal(compareVersionVectors({ a: 2 }, { a: 1 }), "after");
  assert.equal(compareVersionVectors({ a: 2, b: 0 }, { a: 1, b: 1 }), "concurrent");
  assert.deepEqual({ ...mergeVersionVectors({ a: 2, b: 1 }, { a: 1, b: 3, c: 1 }) }, { a: 2, b: 3, c: 1 });
  assert.deepEqual({ ...incrementVersionVector({ a: 1 }, "b") }, { a: 1, b: 1 });

  const local = await makeMut({ mutationId: "l", hlc: { physicalMs: 1_000, logical: 0, nodeId: "a" }, versionVector: { a: 1 } });
  const remote = await makeMut({ mutationId: "r", hlc: { physicalMs: 1_000, logical: 1, nodeId: "b" }, versionVector: { b: 1 } });

  const lww = resolveSyncConflict(local, remote, "LWW_HLC");
  assert.equal(lww.ok && lww.value.mutationId, "r");

  const rej = resolveSyncConflict(local, remote, "EXPLICIT_REJECT");
  assert.equal(rej.ok, false);
  assert.equal(rej.error.code, "SYNC_CONFLICT_VERSION");

  const merged = resolveSyncConflict(local, remote, "MERGE_REDUCER", (c) => ok({ ...c.local, mutationId: "merged" }));
  assert.equal(merged.ok && merged.value.mutationId, "merged");
});

await test("FencingTokenGuard & OCC checkExpectedRevision", async () => {
  const guard = new FencingTokenGuard();
  assert.equal(guard.checkAndAdvance("s1", 5n).ok, true);
  assert.equal(guard.checkAndAdvance("s1", 5n).ok, true);
  const stale = guard.checkAndAdvance("s1", 4n);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "SYNC_STALE_FENCING_TOKEN");

  assert.equal(checkExpectedRevision(2, 2, "doc:1").ok, true);
  const occ = checkExpectedRevision(3, 2, "doc:1");
  assert.equal(occ.ok, false);
  assert.equal(occ.error.code, "SYNC_CONFLICT_VERSION");
});

await test("SyncEngine pullAndApply: dedup, drift rejection, fencing & hash check", async () => {
  const clock = new ManualClock(1_000);
  const applied = [];
  const mut1 = await makeMut({ mutationId: "m1", idempotencyKey: "k1", fencingToken: 2n, hlc: { physicalMs: 1_000, logical: 0, nodeId: "remote" } });
  const mutDup = await makeMut({ mutationId: "m1-dup", idempotencyKey: "k1", fencingToken: 2n, hlc: { physicalMs: 1_001, logical: 0, nodeId: "remote" } });

  const stateLog = {
    async appendIfExpected(m) { applied.push(m.mutationId); return ok({ appliedRevision: applied.length }); },
    async readSince() { return ok({ streamId: "s1", tenantId: "t1", mutations: [], hasMore: false }); }
  };
  let nextBatch = [mut1, mutDup];
  const transport = {
    async pushDeltas() { return ok({ streamId: "s1", acceptedMutationIds: [], rejectedMutationIds: [], latestRevision: 0 }); },
    async pullDeltas() { return ok({ streamId: "s1", tenantId: "t1", mutations: nextBatch, hasMore: false, nextCursor: "cur-1" }); }
  };

  const engine = new SyncEngine({ nodeId: "local", stateLog, transport, clock, maxDriftMs: 5_000 });
  const res = await engine.pullAndApply("s1", undefined, 10, { tenantId: "t1", correlationId: "c1" });
  assert.equal(res.ok, true);
  assert.equal(res.value.appliedCount, 1);
  assert.equal(res.value.duplicateCount, 1);
  assert.deepEqual(applied, ["m1"]);

  // Clock drift rejected
  nextBatch = [await makeMut({ mutationId: "m-drift", idempotencyKey: "k-drift", fencingToken: 3n, hlc: { physicalMs: 99_999, logical: 0, nodeId: "remote" } })];
  const driftRes = await engine.pullAndApply("s1", "cur-1", 10, { tenantId: "t1", correlationId: "c2" });
  assert.equal(driftRes.ok, false);
  assert.equal(driftRes.error.code, "SYNC_CLOCK_DRIFT_EXCEEDED");

  // Hash mismatch rejected
  nextBatch = [await makeMut({ mutationId: "m-badhash", idempotencyKey: "k-bad", fencingToken: 3n, payloadHashHex: "deadbeef", hlc: { physicalMs: 1_002, logical: 0, nodeId: "remote" } })];
  const hashRes = await engine.pullAndApply("s1", "cur-1", 10, { tenantId: "t1", correlationId: "c3" });
  assert.equal(hashRes.ok, false);
  assert.equal(hashRes.error.code, "SYNC_PAYLOAD_HASH_MISMATCH");

  // Stale fencing token rejected
  nextBatch = [await makeMut({ mutationId: "m-stale", idempotencyKey: "k-stale", fencingToken: 1n, hlc: { physicalMs: 1_002, logical: 0, nodeId: "remote" } })];
  const staleRes = await engine.pullAndApply("s1", "cur-1", 10, { tenantId: "t1", correlationId: "c4" });
  assert.equal(staleRes.ok, false);
  assert.equal(staleRes.error.code, "SYNC_STALE_FENCING_TOKEN");
});

console.log(`\nSync Contracts Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
