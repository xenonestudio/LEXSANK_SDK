// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { BoundedHlcClock, FixedClock, formatHlcStamp } from "../../packages/level-0/core-time/dist/index.js";
import { EconomyLedgerEngine, SCALE } from "../../packages/level-1/core-items-economy/dist/index.js";
import { WeatherAtmosphereEngine } from "../../packages/level-1/core-weather-atmosphere/dist/index.js";
import { ItemsSqlAdapter } from "../../packages/adapters/items-sql/dist/index.js";
import { QuestsStoreAdapter } from "../../packages/adapters/quests-store/dist/index.js";
import { WeatherStoreAdapter } from "../../packages/adapters/weather-store/dist/index.js";

const db = new DatabaseSync(":memory:");
const sqlPort = {
  exec: (sql) => db.exec(sql),
  run: (sql, params) => { db.prepare(sql).run(...params); },
  all: (sql, params) => db.prepare(sql).all(...params),
  get: (sql, params) => db.prepare(sql).get(...params)
};

const clock = new FixedClock(50_000_000);
const hlc = new BoundedHlcClock("node-persist", clock);

// 1. ItemsSqlAdapter (real SQLite)
{
  const adapter = new ItemsSqlAdapter(sqlPort, hlc);
  adapter.initSchema();
  assert.equal(adapter.upsertItem("t1", "bag", { instanceId: "i1", itemId: "sword", quantity: 1, durabilityFp: SCALE, healthFp: SCALE }).ok, true);
  assert.equal(adapter.upsertItem("t2", "bag", { instanceId: "i2", itemId: "axe", quantity: 1, durabilityFp: SCALE, healthFp: SCALE }).ok, true);
  const t1Items = adapter.listItems("t1", "bag");
  assert.equal(t1Items.ok && t1Items.value.length === 1 && t1Items.value[0].itemId === "sword", true); // tenant isolation

  const ledger = new EconomyLedgerEngine(hlc, clock);
  ledger.seedBalance("alice", "gold", 500n);
  const tx = await ledger.transfer("tx-1", "alice", "bob", "gold", 150n, "idem-1");
  assert.equal(adapter.appendLedgerEntry("t1", tx.value).ok, true);
  const entries = adapter.listLedgerEntries("t1");
  assert.equal(entries.ok && entries.value.length === 1 && entries.value[0].amountMinor === 150n, true);
}

// 2. QuestsStoreAdapter (real SQLite + OCC)
{
  const adapter = new QuestsStoreAdapter(sqlPort);
  adapter.initSchema();
  const rec = { questId: "q1", state: "active", objectiveProgress: { o1: 1 }, updatedAtHlc: formatHlcStamp(hlc.now()), rewardClaimed: false };
  assert.equal(adapter.saveRecord("t1", "hero", rec, 1).error?.code, "OCC_CONFLICT");
  assert.equal(adapter.saveRecord("t1", "hero", rec, 0).value, 1);
  const loaded = adapter.loadRecord("t1", "hero", "q1");
  assert.equal(loaded.ok && loaded.value.version === 1 && loaded.value.record.objectiveProgress.o1 === 1, true);
  assert.equal(adapter.loadRecord("t2", "hero", "q1").error?.code, "NOT_FOUND");
}

// 3. WeatherStoreAdapter (real SQLite)
{
  const adapter = new WeatherStoreAdapter(sqlPort);
  adapter.initSchema();
  const weather = new WeatherAtmosphereEngine("seed-sql", hlc);
  weather.registerZone("north", "SNOW");
  const snap1 = await weather.stepZone("north", 10, { tenantId: "t1", correlationId: "w1" });
  const snap2 = await weather.stepZone("north", 20, { tenantId: "t1", correlationId: "w2" });
  assert.equal(adapter.saveSnapshot("t1", snap1.value).ok, true);
  assert.equal(adapter.saveSnapshot("t1", snap2.value).ok, true);
  const latest = adapter.loadLatestSnapshot("t1", "north");
  assert.equal(latest.ok && latest.value.worldTick === 20 && latest.value.stateHashHex === snap2.value.stateHashHex, true);
  assert.equal(adapter.loadLatestSnapshot("t2", "north").error?.code, "NOT_FOUND");
}

db.close();
console.log("PASS: game-domain L2 SQLite persistence adapters (items-sql + quests-store + weather-store 3/3)");
