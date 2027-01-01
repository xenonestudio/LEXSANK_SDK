// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock, formatHlcStamp } from "../../packages/level-0/core-time/dist/index.js";
import { NexusRpgRuntime } from "../../packages/level-3/nexus-rpg-runtime/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "l3-rpg-1" };
const clock = new FixedClock(15_000_000);
const hlc = new BoundedHlcClock("nexus-rpg", clock);

const rpg = new NexusRpgRuntime(hlc, clock);
rpg.economy.seedBalance("treasury", "gold", 10_000n);

const dialogue = {
  schemaVersion: 1,
  graphId: "g1",
  entryNodeId: "start",
  nodes: {
    start: { nodeId: "start", kind: "choice", choices: [{ choiceId: "accept", lineKey: "accept", nextNodeId: "done" }] },
    done: { nodeId: "done", kind: "end", lineKey: "ok" }
  }
};
assert.equal(rpg.advanceDialogue(dialogue, "start", "accept", { local: {}, global: {} }, ctx).value?.nodeId, "done");

const questDef = {
  schemaVersion: 1,
  questId: "q-slay",
  minLevel: 1,
  prerequisiteQuestIds: [],
  xpReward: 250,
  objectives: [{ objectiveId: "o1", eventPattern: "mob:kill:**", targetCount: 1 }]
};
const initialRecord = {
  questId: "q-slay",
  state: "active",
  objectiveProgress: {},
  updatedAtHlc: formatHlcStamp(hlc.now()),
  rewardClaimed: false
};

const outcome = await rpg.processQuestEventAndReward({
  actorId: "hero-1",
  questDef,
  record: initialRecord,
  eventTopic: "mob:kill:dragon",
  increment: 1,
  previousTotalXp: 0,
  lootSeed: "drop-q-slay",
  lootTable: [{ entryId: "e1", targetId: "crown", weight: 100, rarity: "legendary", minQty: 1, maxQty: 1 }],
  treasuryAccountId: "treasury",
  goldRewardMinor: 500n,
  completionAchievementId: "ach-dragon-slayer"
});

assert.equal(outcome.ok, true);
assert.equal(outcome.value.quest.state, "completed");
assert.equal(outcome.value.newLevel, 2);
assert.equal(outcome.value.loot[0].targetId, "crown");
assert.equal(rpg.economy.getBalance("hero-1", "gold"), 500n);
assert.equal(rpg.achievements.isUnlocked("hero-1", "ach-dragon-slayer"), true);
assert.equal(outcome.value.outcomeDigestHex.length, 64);

console.log("PASS: nexus-rpg-runtime L3 composition (dialogue + quest + loot + economy + achievements)");
