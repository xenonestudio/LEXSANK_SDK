// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  CellStreamingScheduler,
  GENRE_FRAME_PROFILES,
  rebaseFloatingOrigin
} from "../../packages/level-1/core-world-frames/dist/index.js";
import {
  GlobalStateEngine,
  SchemaMigrationRegistry
} from "../../packages/level-1/core-global-state/dist/index.js";
import {
  FIXED_SCALE,
  MultiscaleEntityManager,
  RolePolicyEngine,
  evaluateAttributeFp
} from "../../packages/level-1/core-entities-characters/dist/index.js";
import {
  FixedTickScheduler,
  SnapshotRingStore,
  computeCanonicalStateDigest
} from "../../packages/level-1/core-net-sync/dist/index.js";

// 1. core-world-frames
{
  assert.equal(GENRE_FRAME_PROFILES.fps.tickRateHz, 128);
  assert.equal(GENRE_FRAME_PROFILES.mmorpg.defaultScaleTier, "S2");
  const rebased = rebaseFloatingOrigin({ scaleTier: "S2", sectorX: 0, sectorY: 0, sectorZ: 0, localX: 4500, localY: 0, localZ: 0 }, 2048);
  assert.equal(rebased.rebased, true);
  assert.equal(rebased.coord.sectorX, 2);
  assert.equal(rebased.coord.localX, 404);

  const badSched = new CellStreamingScheduler({ loadRadius: 500, unloadRadius: 400, maxLoadedCells: 4, maxCellMemoryBytes: 1e6, maxLoadsPerTick: 2, rebaseThresholdMeters: 2048 });
  assert.equal(badSched.planTick([]).error?.code, "INVALID_HYSTERESIS");

  const sched = new CellStreamingScheduler({ loadRadius: 500, unloadRadius: 700, maxLoadedCells: 2, maxCellMemoryBytes: 1e6, maxLoadsPerTick: 2, rebaseThresholdMeters: 2048 });
  const tick1 = sched.planTick([{ cellId: "c1", distanceMeters: 100, targetLod: 0 }, { cellId: "c2", distanceMeters: 300, targetLod: 1 }, { cellId: "c3", distanceMeters: 450, targetLod: 2 }]);
  assert.deepEqual(tick1.value?.toLoad.map((c) => c.cellId), ["c1", "c2"]);
  const tick2 = sched.planTick([{ cellId: "c1", distanceMeters: 600, targetLod: 1 }, { cellId: "c2", distanceMeters: 800, targetLod: 2 }]);
  assert.deepEqual(tick2.value?.toUnload, ["c2"]);
}

// 2. core-global-state
{
  const engine = new GlobalStateEngine("node-1", new BoundedHlcClock("node-1", new FixedClock(1000)));
  const key = { namespace: "world.main", partitionId: "p0" };
  const c1 = await engine.commit({ key, expectedVersion: 0, payloadSchemaVersion: 1, payload: { hp: 100 }, idempotencyKey: "k1" });
  assert.equal(c1.ok, true);
  assert.equal(c1.value.version, 1);
  assert.equal((await engine.commit({ key, expectedVersion: 1, payloadSchemaVersion: 1, payload: { hp: 90 }, idempotencyKey: "k1" })).error?.code, "STATE_IDEMPOTENCY_CONFLICT");
  assert.equal((await engine.commit({ key, expectedVersion: 0, payloadSchemaVersion: 1, payload: { hp: 90 } })).error?.code, "STATE_VERSION_CONFLICT");

  const mig = new SchemaMigrationRegistry();
  mig.register({ fromVersion: 1, toVersion: 2, migrate: (p) => ({ ...p, v: 2 }) });
  assert.deepEqual(mig.migrateTo({ hp: 100 }, 1, 2).value, { hp: 100, v: 2 });
}

// 3. core-entities-characters
{
  const res = evaluateAttributeFp(
    { key: "atk", baseDefaultFp: 10 * FIXED_SCALE, minFp: 0, maxFp: 100 * FIXED_SCALE, integerOnly: false },
    10 * FIXED_SCALE,
    [
      { id: "m1", attributeKey: "atk", sourceId: "sword", op: "flat_add", valueFp: 5 * FIXED_SCALE, priority: 1 },
      { id: "m2", attributeKey: "atk", sourceId: "buff", op: "percent_add", valueFp: 2000, priority: 2 } // +20%
    ]
  );
  assert.equal(res.value, 18 * FIXED_SCALE);

  const roles = new RolePolicyEngine();
  roles.register({ roleId: "base", label: "Base", parentRoleIds: [], capabilities: ["entity:read"] });
  roles.register({ roleId: "mage", label: "Mage", parentRoleIds: ["base"], capabilities: ["spell:**"] });
  assert.equal(roles.hasCapability("mage", "entity:read"), true);
  assert.equal(roles.hasCapability("mage", "spell:fire:cast"), true);
  assert.equal(roles.hasCapability("mage", "admin:ban"), false);

  const em = new MultiscaleEntityManager();
  assert.equal(em.upsert({ entityId: "root", tier: "macro", state: "active" }).ok, true);
  assert.equal(em.upsert({ entityId: "child", tier: "micro", state: "active", parentId: "root" }).ok, true);
  assert.equal(em.upsert({ entityId: "root", tier: "macro", state: "active", parentId: "child" }).error?.code, "CYCLE_DETECTED");
}

// 4. core-net-sync
{
  const sched = new FixedTickScheduler(50); // 20ms step
  assert.equal(sched.advance(55), 2);
  assert.equal(sched.currentTick(), 2);

  const store = new SnapshotRingStore(2);
  const s1 = await store.save(1, new Uint8Array([1, 2, 3]));
  assert.equal(store.verifyChecksum(1, s1.value.checksumHex).ok, true);
  assert.equal(store.verifyChecksum(1, "0000").error?.code, "DESYNC_DETECTED");
  await store.save(2, new Uint8Array([4, 5, 6]));
  await store.save(3, new Uint8Array([7, 8, 9]));
  assert.equal(store.get(1).error?.code, "SNAPSHOT_NOT_FOUND");
  store.dispose();

  const d1 = await computeCanonicalStateDigest({ b: 2, a: 1 });
  const d2 = await computeCanonicalStateDigest({ a: 1, b: 2 });
  assert.equal(d1, d2);
}

console.log("PASS: phase-5a foundation packages (4/4 verification groups)");
