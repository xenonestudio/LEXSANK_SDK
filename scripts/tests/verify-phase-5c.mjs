// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock, formatHlcStamp } from "../../packages/level-0/core-time/dist/index.js";
import {
  EconomyLedgerEngine,
  InventoryContainer,
  SCALE,
  applyDamageFp,
  applyDurabilityWear,
  applyHealFp,
  computeDensityFp,
  computeDynamicValueMinor,
  computeMarketPriceMinor,
  computeStaticFrictionFp,
  doesItemFloat,
  repairItem
} from "../../packages/level-1/core-items-economy/dist/index.js";
import {
  computeSoftPityBoostBps,
  evaluateExtendedRequirementAst,
  evaluateRequirementAst,
  rollAffixesDeterministic,
  rollLootDeterministic
} from "../../packages/level-1/core-loot-requirements/dist/index.js";
import {
  FactionReputationTracker,
  MasteryTracker,
  RewardCoordinator,
  applyQuestEvent,
  computeLevelFromXp,
  computeXpProgress,
  transitionQuestState,
  validateQuestDag
} from "../../packages/level-1/core-quests-progression/dist/index.js";
import {
  AchievementUnlockLedger,
  DynamicEventEngine,
  GlobalEventCoordinator,
  StreakAchievementTracker,
  TemporalEventScheduler
} from "../../packages/level-1/core-events-achievements/dist/index.js";
import {
  MAX_SUBTREE_DEPTH,
  SubtreeCallStack,
  applyVariableMutations,
  evaluateConditionAst,
  resolveSemanticTransition,
  selectDialogueChoice
} from "../../packages/level-1/core-dialogue-narrative/dist/index.js";
import {
  DiagnosticSpanTracer,
  TelemetryDiagnosticsService,
  detectThresholdAnomaly,
  evaluateSlo
} from "../../packages/level-1/core-telemetry-diagnostics/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "c5c" };
const clock = new FixedClock(5_000_000);
const hlc = new BoundedHlcClock("node-5c", clock);

// 1. core-items-economy
{
  const def = {
    schemaVersion: 1,
    itemId: "sword-1",
    maxStack: 1,
    maxDurabilityFp: SCALE,
    maxHealthFp: SCALE,
    baseValueMinor: 1000n,
    physics: { massGrams: 1200, volumeCm3: 400, frictionFp: 4000, buoyancyFp: 100 }
  };
  const inst = { instanceId: "i1", itemId: "sword-1", quantity: 1, durabilityFp: SCALE, healthFp: SCALE };
  const worn = applyDurabilityWear(inst, 4000);
  assert.equal(worn.value.durabilityFp, 6000);
  assert.equal(computeDynamicValueMinor(worn.value, def), 800n);
  assert.equal(repairItem(worn.value, def, 5000).value.durabilityFp, SCALE);

  const ledger = new EconomyLedgerEngine(hlc, clock);
  ledger.seedBalance("alice", "gold", 500n);
  const tx1 = await ledger.transfer("tx1", "alice", "bob", "gold", 200n, "idem-tx1");
  const tx1Dup = await ledger.transfer("tx1", "alice", "bob", "gold", 200n, "idem-tx1");
  assert.equal(tx1.ok, true);
  assert.equal(tx1Dup.value.receiptDigestHex, tx1.value.receiptDigestHex);
  assert.equal(ledger.getBalance("alice", "gold"), 300n);
  assert.equal(ledger.getBalance("bob", "gold"), 200n);
  assert.equal((await ledger.transfer("tx2", "alice", "bob", "gold", 999n, "idem-tx2")).error?.code, "LEDGER_INSUFFICIENT_FUNDS");

  // InventoryContainer: stacking, split, weight cap, equip, transfer rollback
  const potionDef = { ...def, itemId: "potion", maxStack: 5, physics: { massGrams: 100, volumeCm3: 200, frictionFp: 3000, buoyancyFp: 500 } };
  const bag = new InventoryContainer({ containerId: "bag-1", maxSlots: 2, maxMassGrams: 600 });
  const chest = new InventoryContainer({ containerId: "chest-1", maxSlots: 1, maxMassGrams: 150 });
  bag.registerDefinition(potionDef);
  assert.equal(bag.addItem({ instanceId: "p1", itemId: "potion", quantity: 3, durabilityFp: SCALE, healthFp: SCALE }).ok, true);
  assert.equal(bag.addItem({ instanceId: "p2", itemId: "potion", quantity: 2, durabilityFp: SCALE, healthFp: SCALE }).value?.quantity, 5);
  assert.equal(bag.getSlotCount(), 1);
  assert.equal(bag.addItem({ instanceId: "p3", itemId: "potion", quantity: 2, durabilityFp: SCALE, healthFp: SCALE }).error?.code, "OVER_WEIGHT_LIMIT");
  const split = bag.splitStack("p1", 2, "p-split");
  assert.equal(split.ok && split.value.quantity === 2 && bag.getItem("p1")?.quantity === 3, true);
  assert.equal(bag.equip("belt", "p-split").ok, true);
  assert.equal(bag.equip("belt", "p1").error?.code, "EQUIPMENT_SLOT_OCCUPIED");
  assert.equal(bag.transferTo(chest, "p1", 2).error?.code, "OVER_WEIGHT_LIMIT"); // rolls back
  assert.equal(bag.getItem("p1")?.quantity, 3);
  assert.equal(bag.transferTo(chest, "p1", 1).ok, true);
  assert.equal(chest.getTotalMassGrams(), 100);

  // Health engine
  const dmg = applyDamageFp({ currentFp: SCALE, maxFp: SCALE }, 5000, 2000); // 4000 effective -> 6000 left
  assert.equal(dmg.ok && dmg.value.pool.currentFp === 6000 && dmg.value.state === "wounded", true);
  const fatal = applyDamageFp(dmg.value.pool, 10000, 0);
  assert.equal(fatal.ok && fatal.value.state === "destroyed", true);
  assert.equal(applyHealFp(fatal.value.pool, 1000).error?.code, "HEALTH_DEAD");
  assert.equal(applyHealFp(fatal.value.pool, 1000, true).value?.state, "critical");

  // Physics helpers
  assert.equal(computeDensityFp(potionDef.physics), 5000);
  assert.equal(doesItemFloat(potionDef.physics), true);
  assert.equal(doesItemFloat(def.physics), false);
  assert.equal(computeStaticFrictionFp(def.physics, 5000), 2000);

  // Pricing engine (bigint exact)
  const price = computeMarketPriceMinor({ ...inst, quantity: 2 }, def, {
    rarity: "rare", // 1.75x
    supplyDemandFp: 12_000, // 1.2x
    merchantDiscountFp: 1_000, // -10%
    taxRateFp: 1_000 // +10%
  });
  assert.equal(price.conditionAdjustedMinor, 2000n);
  assert.equal(price.totalMinor, 4158n); // 2000 * 1.75 * 1.2 * 0.9 * 1.1
}

// 2. core-loot-requirements
{
  const table = [
    { entryId: "e1", targetId: "coin", weight: 8000, rarity: "common", minQty: 1, maxQty: 5 },
    { entryId: "e2", targetId: "relic", weight: 2000, rarity: "legendary", minQty: 1, maxQty: 1 }
  ];
  const rA = await rollLootDeterministic("drop-seed-1", table, 3, 9, { targetRarities: ["legendary"], hardPityThreshold: 10 });
  const rB = await rollLootDeterministic("drop-seed-1", table, 3, 9, { targetRarities: ["legendary"], hardPityThreshold: 10 });
  assert.equal(rA.ok, true);
  assert.equal(rA.value.items[0].triggeredHardPity, true);
  assert.equal(rA.value.items[0].rarity, "legendary");
  assert.deepEqual(rA.value.items, rB.value.items);

  const ast = {
    kind: "all",
    children: [
      { kind: "min_level", value: 10 },
      { kind: "faction_reputation", factionId: "guild", minStanding: 50 }
    ]
  };
  assert.equal(evaluateRequirementAst(ast, { level: 12, tags: [], factionStandings: { guild: 60 } }).value, true);
  assert.equal(evaluateRequirementAst(ast, { level: 5, tags: [], factionStandings: { guild: 60 } }).value, false);

  // Soft pity, affixes (unique group), and extended requirement AST
  assert.equal(computeSoftPityBoostBps(5, 5, 250), 250);
  assert.equal(computeSoftPityBoostBps(4, 5, 250), 0);
  const affixes = await rollAffixesDeterministic(
    "affix-seed-1",
    [
      { affixId: "fire_dmg", group: "element", weight: 50, minTier: 1, maxTier: 3 },
      { affixId: "ice_dmg", group: "element", weight: 50, minTier: 1, maxTier: 3 },
      { affixId: "swift", group: "speed", weight: 100, minTier: 1, maxTier: 2 }
    ],
    3
  );
  assert.equal(affixes.ok && affixes.value.length === 2, true); // only 2 distinct groups

  const extAst = {
    kind: "all",
    children: [
      { kind: "archetype", allowed: ["mage", "paladin"] },
      { kind: "attribute", key: "str", op: "gte", value: 15 },
      { kind: "item_condition", minDurabilityFp: 2000 },
      { kind: "hlc_window", notBeforeMs: 1000, notAfterMs: 5000 }
    ]
  };
  assert.equal(
    evaluateExtendedRequirementAst(extAst, { level: 10, archetype: "paladin", attributes: { str: 18 }, itemDurabilityFp: 5000, nowMs: 2500 }).value,
    true
  );
  assert.equal(
    evaluateExtendedRequirementAst(extAst, { level: 10, archetype: "paladin", attributes: { str: 18 }, itemDurabilityFp: 0, nowMs: 2500 }).value,
    false
  );
}

// 3. core-quests-progression
{
  const q1 = {
    schemaVersion: 1,
    questId: "q1",
    minLevel: 1,
    prerequisiteQuestIds: [],
    xpReward: 100,
    objectives: [{ objectiveId: "o1", eventPattern: "mob:kill:**", targetCount: 2 }]
  };
  const q2 = { ...q1, questId: "q2", prerequisiteQuestIds: ["q1"] };
  assert.equal(validateQuestDag([q1, q2]).ok, true);
  assert.equal(validateQuestDag([{ ...q1, prerequisiteQuestIds: ["q2"] }, q2]).error?.code, "QUEST_CYCLE_DETECTED");

  let rec = { questId: "q1", state: "available", objectiveProgress: {}, updatedAtHlc: formatHlcStamp(hlc.now()), rewardClaimed: false };
  rec = transitionQuestState(rec, "active", hlc).value;
  rec = applyQuestEvent(q1, rec, "mob:kill:goblin", 2, hlc);
  assert.equal(rec.state, "completed");
  assert.equal(computeLevelFromXp(350, 100), 3);

  // Configurable XP curves (linear, quadratic, tabular)
  assert.equal(computeXpProgress(350, { kind: "linear", baseXp: 100 }).value?.level, 3);
  assert.equal(computeXpProgress(600, { kind: "quadratic", baseXp: 100 }).value?.level, 3); // 100 + 400
  const tab = computeXpProgress(250, { kind: "tabular", thresholds: [100, 300, 600] });
  assert.equal(tab.ok && tab.value.level === 2 && tab.value.xpIntoLevel === 150, true);
  assert.equal(computeXpProgress(50, { kind: "tabular", thresholds: [] }).error?.code, "INVALID_XP_CURVE");

  // Faction reputation & mastery
  const rep = new FactionReputationTracker();
  assert.equal(rep.addStanding("guild", 4500).tier, "honored");
  assert.equal(rep.addStanding("guild", -20000).standing, -10000);
  const mastery = new MasteryTracker(200, 3);
  assert.equal(mastery.grantXp("archery", 999).rank, 3);

  // RewardCoordinator (OCC + idempotency)
  const rc = new RewardCoordinator(hlc);
  assert.equal(rc.claimReward("p1", "q1", 1, "k1").error?.code, "OCC_VERSION_CONFLICT");
  const claim1 = rc.claimReward("p1", "q1", 0, "k1");
  assert.equal(claim1.ok && claim1.value.version === 1, true);
  assert.equal(rc.claimReward("p1", "q1", 0, "k1").value?.version, 1); // idempotent replay
  assert.equal(rc.claimReward("p2", "q1", 0, "k1").error?.code, "DUPLICATE_IDEMPOTENCY_KEY");
  assert.equal(rc.claimReward("p1", "q1", 1, "k2").error?.code, "REWARD_ALREADY_CLAIMED");
}

// 4. core-events-achievements
{
  const sched = new TemporalEventScheduler();
  const def = { schemaVersion: 1, eventId: "ev1", scope: "temporal", topicPattern: "world:eclipse:**", title: "Eclipse", window: { startsAtMs: 100, endsAtMs: 200 } };
  assert.equal(sched.evaluateWindow(def, 50), "scheduled");
  assert.equal(sched.evaluateWindow(def, 150), "active");
  assert.equal(sched.evaluateWindow(def, 250), "expired");
  assert.equal(sched.matchesTopic(def, "world:eclipse:start"), true);

  const ledger = new AchievementUnlockLedger(hlc, clock);
  assert.equal(ledger.equipTitle("p1", "hero", "ach-1").error?.code, "TITLE_NOT_UNLOCKED");
  const rec = await ledger.unlock("p1", "ach-1", "idem-a1");
  assert.equal(rec.receiptDigestHex.length, 64);
  assert.equal(ledger.equipTitle("p1", "hero", "ach-1").ok, true);
  assert.equal(ledger.getEquippedTitle("p1"), "hero");

  // DynamicEventEngine, GlobalEventCoordinator (OCC + idempotency), StreakAchievementTracker
  const dyn = new DynamicEventEngine(clock, 10, 1000);
  dyn.register({ ...def, scope: "dynamic" });
  assert.equal(dyn.evaluateTopic("p1", "world:eclipse:peak").length, 1);

  const gec = new GlobalEventCoordinator(hlc, clock);
  await gec.registerEvent("g-boss", 100);
  assert.equal((await gec.applyDelta("g-boss", 60, 1, "d1")).error?.code, "OCC_CONFLICT");
  const d1 = await gec.applyDelta("g-boss", 60, 0, "d1");
  assert.equal(d1.ok && d1.value.progress === 60 && d1.value.version === 1, true);
  assert.equal((await gec.applyDelta("g-boss", 60, 0, "d1")).value?.version, 1); // idempotent
  const d2 = await gec.applyDelta("g-boss", 50, 1, "d2");
  assert.equal(d2.ok && d2.value.completed === true && d2.value.progress === 100, true);
  assert.equal((await gec.applyDelta("g-boss", 10, 2, "d3")).error?.code, "EVENT_TERMINAL_STATE");

  const streaks = new StreakAchievementTracker();
  assert.equal(streaks.recordAndEvaluate("p1", "headshot", 1000, 5000, 3).unlocked, false);
  assert.equal(streaks.recordAndEvaluate("p1", "headshot", 2000, 5000, 3).unlocked, false);
  assert.equal(streaks.recordAndEvaluate("p1", "headshot", 3000, 5000, 3).unlocked, true);
  assert.equal(streaks.recordAndEvaluate("p1", "headshot", 10000, 5000, 3).countInWindow, 1);
}

// 5. core-dialogue-narrative
{
  const cond = { kind: "and", children: [{ kind: "gte", scope: "global", key: "reputation", value: 10 }, { kind: "matches_pattern", scope: "local", key: "topic", pattern: "quest:**" }] };
  assert.equal(evaluateConditionAst(cond, { local: { topic: "quest:intro" }, global: { reputation: 20 } }).value, true);

  const graph = {
    schemaVersion: 1,
    graphId: "g1",
    entryNodeId: "n1",
    nodes: {
      n1: { nodeId: "n1", kind: "choice", choices: [{ choiceId: "c1", lineKey: "hi", nextNodeId: "n2", condition: cond }] },
      n2: { nodeId: "n2", kind: "end", lineKey: "bye" }
    }
  };
  assert.equal(selectDialogueChoice(graph, "n1", "c1", { local: { topic: "quest:intro" }, global: { reputation: 20 } }, ctx).value?.nodeId, "n2");
  assert.equal(selectDialogueChoice(graph, "n1", "c1", { local: { topic: "other" }, global: { reputation: 20 } }, ctx).error?.code, "INVALID_CHOICE");

  // Variable mutations, semantic intent fallback, subtree call stack
  const mutated = applyVariableMutations({ local: { count: 1, flag: false }, globalPatches: [] }, [
    { scope: "local", key: "count", op: "increment", value: 2 },
    { scope: "local", key: "flag", op: "toggle" },
    { scope: "global", key: "trust", op: "increment", value: 5 }
  ]);
  assert.equal(mutated.ok && mutated.value.local.count === 3 && mutated.value.local.flag === true && mutated.value.globalPatches.length === 1, true);
  assert.equal(applyVariableMutations({ local: {}, globalPatches: [] }, [{ scope: "local", key: "__proto__", op: "set", value: 1 }]).error?.code, "GRAPH_INVALID");

  const semHit = await resolveSemanticTransition({
    sessionId: "s1",
    nodeId: "n1",
    rawInput: "my token is secret",
    locale: "es",
    allowedRoutes: { negotiate: "n-deal", attack: "n-fight" },
    confidenceThresholdFixed: 7000,
    fallbackNodeId: "n-fallback",
    port: { resolveIntent: async () => ({ ok: true, value: [{ intentId: "negotiate", confidenceFixed: 8500 }] }) },
    ctx
  });
  assert.equal(semHit.ok && semHit.value.nextNodeId === "n-deal" && semHit.value.usedFallback === false, true);

  const semLow = await resolveSemanticTransition({
    sessionId: "s1",
    nodeId: "n1",
    rawInput: "hm",
    locale: "es",
    allowedRoutes: { negotiate: "n-deal" },
    confidenceThresholdFixed: 7000,
    fallbackNodeId: "n-fallback",
    port: { resolveIntent: async () => ({ ok: true, value: [{ intentId: "negotiate", confidenceFixed: 4000 }] }) },
    ctx
  });
  assert.equal(semLow.ok && semLow.value.nextNodeId === "n-fallback" && semLow.value.usedFallback === true, true);

  const sub = new SubtreeCallStack();
  for (let i = 0; i < MAX_SUBTREE_DEPTH; i++) assert.equal(sub.push(`g${i}`, `r${i}`).ok, true);
  assert.equal(sub.push("overflow", "r").error?.code, "GRAPH_INVALID");
  assert.equal(sub.pop()?.graphId, `g${MAX_SUBTREE_DEPTH - 1}`);
}

// 6. core-telemetry-diagnostics
{
  assert.equal(evaluateSlo({ metricName: "latency", targetFixed: 5000, warningFixed: 8000, comparator: "lte" }, 4000), "healthy");
  const svc = new TelemetryDiagnosticsService(hlc, clock, 16);
  assert.equal(svc.recordLatencyFixed(3200, { apiKey: "secret-123" }).ok, true);
  const report = await svc.buildReport("rep-1", { metricName: "latency", targetFixed: 5000, warningFixed: 8000, comparator: "lte" }, "ok");
  assert.equal(report.overallStatus, "healthy");
  assert.equal(report.digestHex.length, 64);
  svc.dispose();

  // Span tracer & anomaly detector
  const tracer = new DiagnosticSpanTracer(hlc, clock);
  const s = tracer.startSpan("trace-1", "db.query", undefined, { token: "secret-xyz" });
  assert.equal(s.ok && s.value.attributes.token === "[REDACTED]", true);
  assert.equal(tracer.endSpan(s.value.spanId, "ok").ok, true);
  assert.equal(tracer.drainCompleted().length, 1);

  assert.equal(detectThresholdAnomaly({ componentId: "gpu", metricName: "temp", observedFixed: 6000, expectedFixed: 5000, warnDeltaFixed: 2000, criticalDeltaFixed: 4000, detectedAtMs: 100 }), null);
  assert.equal(detectThresholdAnomaly({ componentId: "gpu", metricName: "temp", observedFixed: 9500, expectedFixed: 5000, warnDeltaFixed: 2000, criticalDeltaFixed: 4000, detectedAtMs: 100 })?.severity, "critical");
}

console.log("PASS: phase-5c RPG/economy/narrative/diagnostics packages (6/6 verification groups)");
