// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MetalRayTracingAdapter } from "@lexsank/adapter-gpu-metal";
import { ItemsSqlAdapter } from "@lexsank/adapter-items-sql";
import { QuestsStoreAdapter } from "@lexsank/adapter-quests-store";
import { WeatherStoreAdapter } from "@lexsank/adapter-weather-store";
import { VramBudgetManager } from "@lexsank/core-gpu";
import { SCALE } from "@lexsank/core-items-economy";
import { BoundedHlcClock, FixedClock, formatHlcStamp } from "@lexsank/core-time";
import { NexusAiEdgeRuntime } from "@lexsank/nexus-ai-edge-runtime";
import { NexusGpuOrchestrator } from "@lexsank/nexus-gpu-orchestrator";
import { NexusRpgRuntime } from "@lexsank/nexus-rpg-runtime";
import { NexusWorldRuntime } from "@lexsank/nexus-world-runtime";

async function runDemo(): Promise<void> {
  const ctx = { tenantId: "demo", correlationId: "nexus-demo-run-1" };
  const clock = new FixedClock(100_000_000);
  const hlc = new BoundedHlcClock("nexus-demo", clock);

  // In-memory SQLite port shared across the 3 L2 persistence adapters
  const db = new DatabaseSync(":memory:");
  const sqlPort = {
    exec: (sql: string): void => {
      db.exec(sql);
    },
    run: (sql: string, params: readonly (string | number | bigint | null)[]): void => {
      db.prepare(sql).run(...params);
    },
    all: <T extends Record<string, unknown>>(
      sql: string,
      params: readonly (string | number | bigint | null)[]
    ): readonly T[] => db.prepare(sql).all(...params) as unknown as readonly T[],
    get: <T extends Record<string, unknown>>(
      sql: string,
      params: readonly (string | number | bigint | null)[]
    ): T | undefined => db.prepare(sql).get(...params) as T | undefined
  };

  const itemsStore = new ItemsSqlAdapter(sqlPort, hlc);
  const questsStore = new QuestsStoreAdapter(sqlPort);
  const weatherStore = new WeatherStoreAdapter(sqlPort);
  itemsStore.initSchema();
  questsStore.initSchema();
  weatherStore.initSchema();

  // 1. World Runtime L3
  const world = new NexusWorldRuntime("mmorpg", "demo-seed", hlc, clock);
  assert.equal(world.registerZone("citadel").ok, true);
  const tickOutcome = await world.step(
    { zoneId: "citadel", elapsedMs: 50, cameraDistanceToHeroMeters: 45 },
    ctx
  );
  assert.equal(tickOutcome.ok, true);
  assert.equal(weatherStore.saveSnapshot("demo", tickOutcome.value.atmosphere).ok, true);
  const persistedWeather = weatherStore.loadLatestSnapshot("demo", "citadel");
  assert.equal(persistedWeather.ok, true);

  // 2. RPG Runtime L3 + SQLite persistence
  const rpg = new NexusRpgRuntime(hlc, clock);
  rpg.economy.seedBalance("treasury", "gold", 5_000n);
  const questOutcome = await rpg.processQuestEventAndReward({
    actorId: "hero-1",
    questDef: {
      schemaVersion: 1,
      questId: "q-citadel",
      minLevel: 1,
      prerequisiteQuestIds: [],
      xpReward: 300,
      objectives: [{ objectiveId: "defeat", eventPattern: "boss:**", targetCount: 1 }]
    },
    record: {
      questId: "q-citadel",
      state: "active",
      objectiveProgress: {},
      updatedAtHlc: formatHlcStamp(hlc.now()),
      rewardClaimed: false
    },
    eventTopic: "boss:warden:defeated",
    increment: 1,
    previousTotalXp: 0,
    lootSeed: "citadel-drop",
    lootTable: [{ entryId: "e1", targetId: "citadel-blade", weight: 100, rarity: "epic", minQty: 1, maxQty: 1 }],
    treasuryAccountId: "treasury",
    goldRewardMinor: 750n,
    completionAchievementId: "ach-warden"
  });
  assert.equal(questOutcome.ok, true);
  assert.equal(questsStore.saveRecord("demo", "hero-1", questOutcome.value.quest, 0).ok, true);
  if (questOutcome.value.rewardTransfer) {
    assert.equal(itemsStore.appendLedgerEntry("demo", questOutcome.value.rewardTransfer).ok, true);
  }
  assert.equal(
    itemsStore.upsertItem("demo", "bag", {
      instanceId: "blade-1",
      itemId: "citadel-blade",
      quantity: 1,
      durabilityFp: SCALE,
      healthFp: SCALE
    }).ok,
    true
  );

  // 3. AI Edge Runtime L3 (thermal-aware planning)
  const aiEdge = new NexusAiEdgeRuntime(hlc);
  const aiDecision = await aiEdge.planModalityExecution(
    { modality: "slm", thermalState: "elevated", requestedMaxTokens: 512 },
    ctx
  );
  assert.equal(aiDecision.ok, true);
  assert.equal(aiDecision.value.degraded && aiDecision.value.maxTokensHint === 384, true);

  // 4. GPU Orchestrator L3 + Metal RT L2 adapter
  const vram = new VramBudgetManager(64_000_000, 8_000_000, clock);
  const metal = new MetalRayTracingAdapter({
    getCapabilities: () => ({ supportsRaytracing: true, unifiedMemory: true, isThermalThrottled: false }),
    queryMemory: async () => ({ resultBytes: 512, buildScratchBytes: 128, updateScratchBytes: 64 }),
    buildPrimitiveAs: async () => "prim-demo",
    buildInstanceAs: async () => "inst-demo",
    refit: async () => {},
    compact: async () => 256,
    createIntersectorPipeline: async () => "pipe-demo",
    buildIntersectionTable: async () => "tbl-demo",
    dispatchIntersector: async () => {},
    denoise: async (f) => `${f}:denoised`
  });
  const gpu = new NexusGpuOrchestrator(
    vram,
    [{ backendId: "metal", accel: metal, pipeline: metal, denoiser: metal }],
    hlc
  );
  const frame = await gpu.renderFrame(
    {
      frameId: "demo-frame-1",
      tlas: {
        tlasId: "citadel-tlas",
        strategy: "SAH",
        instances: [
          {
            instanceId: 1,
            blasId: "prim-demo",
            transform3x4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
            visibilityMask: 0xff,
            sbtOffset: 0
          }
        ]
      },
      rtConfig: { maxBounces: 3, samplesPerPixel: 4, inlineRayQuery: true, enableDenoising: true },
      postProcess: {
        width: 640,
        height: 360,
        hdrBytesPerPixel: 8,
        toneMapping: "aces_filmic",
        enabledPasses: ["bloom", "tone_mapping"],
        maxTransientTargets: 2
      },
      thermalState: "nominal"
    },
    ctx
  );
  assert.equal(frame.ok, true);
  assert.equal(frame.value.denoisedFrameHandle, "demo-frame-1:denoised");
  assert.equal(vram.allocatedBytes, 0);

  world.dispose();
  db.close();
  console.log(
    `PASS: @lexsank/nexus-demo E2E | tick=${tickOutcome.value.tick} quest=${questOutcome.value.quest.state} level=${questOutcome.value.newLevel} aiTokens=${aiDecision.value.maxTokensHint} frame=${frame.value.denoisedFrameHandle}`
  );
}

runDemo().catch((cause) => {
  console.error("DEMO FAILED:", cause);
  process.exit(1);
});
