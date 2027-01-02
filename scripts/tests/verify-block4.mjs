// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { FIXED_SCALE, aabbOverlaps, raycastAabbFp, sphereOverlaps } from "../../packages/level-1/core-physics-fixed/dist/index.js";
import { CraftingQueue } from "../../packages/level-1/core-crafting/dist/index.js";
import { ReplayRecorder, verifyReplayChain } from "../../packages/level-1/core-replay/dist/index.js";

// 1. core-physics-fixed
{
  const a = { min: { x: 0, y: 0, z: 0 }, max: { x: 10_000, y: 10_000, z: 10_000 } };
  const b = { min: { x: 5_000, y: 0, z: 0 }, max: { x: 15_000, y: 10_000, z: 10_000 } };
  const c = { min: { x: 20_000, y: 0, z: 0 }, max: { x: 30_000, y: 10_000, z: 10_000 } };
  assert.equal(aabbOverlaps(a, b), true);
  assert.equal(aabbOverlaps(a, c), false);

  assert.equal(sphereOverlaps({ center: { x: 0, y: 0, z: 0 }, radiusFp: 5_000 }, { center: { x: 8_000, y: 0, z: 0 }, radiusFp: 5_000 }), true);
  assert.equal(sphereOverlaps({ center: { x: 0, y: 0, z: 0 }, radiusFp: 5_000 }, { center: { x: 12_000, y: 0, z: 0 }, radiusFp: 5_000 }), false);

  const hit = raycastAabbFp({ x: -10_000, y: 5_000, z: 5_000 }, { x: FIXED_SCALE, y: 0, z: 0 }, a);
  assert.equal(hit.ok && hit.value.hit && hit.value.distanceFp === 10_000, true);
  const miss = raycastAabbFp({ x: -10_000, y: 50_000, z: 5_000 }, { x: FIXED_SCALE, y: 0, z: 0 }, a);
  assert.equal(miss.ok && !miss.value.hit, true);
}

// 2. core-crafting
{
  const clock = new ManualClock(1_000);
  const queue = new CraftingQueue(clock, 4);
  queue.registerRecipe({
    recipeId: "iron-sword",
    outputItemId: "sword",
    outputQuantity: 1,
    durationMs: 5_000,
    ingredients: [{ itemId: "iron", quantity: 2 }, { itemId: "wood", quantity: 1 }]
  });
  assert.equal(queue.enqueue("iron-sword", { iron: 1, wood: 1 }).error?.code, "INSUFFICIENT_INGREDIENTS");
  const enq = queue.enqueue("iron-sword", { iron: 5, wood: 2 });
  assert.equal(enq.ok && enq.value.remainingStock.iron === 3 && enq.value.remainingStock.wood === 1, true);
  assert.equal(queue.collectCompleted().length, 0);
  clock.advanceBy(5_000);
  const done = queue.collectCompleted();
  assert.equal(done.length === 1 && done[0].outputItemId === "sword", true);
}

// 3. core-replay
{
  const rec = new ReplayRecorder("match-1");
  assert.equal((await rec.record(1, { move: "right" })).ok, true);
  assert.equal((await rec.record(2, { jump: true })).ok, true);
  assert.equal((await rec.record(2, { jump: false })).error?.code, "TICK_REGRESSION");
  const frames = rec.getFrames();
  assert.equal((await verifyReplayChain("match-1", frames)).ok, true);
  const tampered = [{ ...frames[0], input: { move: "left" } }, frames[1]];
  assert.equal((await verifyReplayChain("match-1", tampered)).error?.code, "REPLAY_TAMPERED");
}

console.log("PASS: block 4 new L1 modules (physics-fixed + crafting + replay 3/3)");
