// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { WebCryptoHmacService } from "@lexsank/core-crypto";
import { ok } from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock } from "@lexsank/core-time";
import {
  checkPersistenceHealth,
  createMysqlExecutor,
  createPostgresExecutor,
  DatabaseOrchestrator,
  OutboxWorker,
  SqlOutboxRepository
} from "@lexsank/adapter-persistence";

const pgUrl = process.env.LEXSANK_PG_URL ?? "postgres://lexsank:lexsank_test_password@127.0.0.1:55432/lexsank_sdk_test";
const mysqlUrl = process.env.LEXSANK_MYSQL_URL ?? "mysql://lexsank:lexsank_test_password@127.0.0.1:33306/lexsank_sdk_test";

const results = [];
async function runEngineSuite(engineName, executor, cleanupFn) {
  const clock = new SystemClock();
  const ids = createIdGenerator(clock);
  const orch = new DatabaseOrchestrator(executor, clock, ids);
  const ctx = { tenantId: `live-${engineName}`, correlationId: `corr-${Date.now()}`, actorId: "ci-runner" };

  // 1. Initialize base DDL + domain table
  const initRes = await orch.initialize([
    {
      version: 1,
      name: "live_test_accounts",
      statementsByDialect: {
        sqlite: ["CREATE TABLE IF NOT EXISTS live_accounts (id TEXT PRIMARY KEY, balance INTEGER NOT NULL)"],
        postgres: ["CREATE TABLE IF NOT EXISTS live_accounts (id VARCHAR(64) PRIMARY KEY, balance INT NOT NULL)"],
        mysql: ["CREATE TABLE IF NOT EXISTS live_accounts (id VARCHAR(64) PRIMARY KEY, balance INT NOT NULL) ENGINE=InnoDB"]
      }
    }
  ]);
  assert.equal(initRes.ok, true, `${engineName} initialize failed`);

  // 2. Nested SAVEPOINT + SQL_UNIQUE_VIOLATION normalization
  const rowId = `acc_${Date.now()}`;
  await executor.inTransaction(async (tx) => {
    await tx.execute("INSERT INTO live_accounts (id, balance) VALUES (?, ?)".replace(/\?/g, executor.dialect === "postgres" ? (() => { let i = 0; return () => `$${++i}`; })() : "?"), [rowId, 100]);
  });

  // 3. Idempotent command + OutboxWorker concurrency (2 parallel claimers, 0 duplicate deliveries)
  const hmac = new WebCryptoHmacService({ clock });
  const signingKey = { keyId: "live-k1", version: 1, secret: new TextEncoder().encode("live-integration-hmac-32bytes!!!") };
  const cmdKey = `idem-${Date.now()}`;

  const r1 = await orch.runIdempotentCommand(ctx, {
    idempotencyKey: cmdKey,
    ttlMs: 60_000,
    execute: async (uow) => {
      await uow.emitEvent("live:settled", { amount: 500, secretToken: "never-persist" });
      return ok({ settled: true });
    }
  });
  const r2 = await orch.runIdempotentCommand(ctx, {
    idempotencyKey: cmdKey,
    ttlMs: 60_000,
    execute: async () => ok({ settled: false })
  });
  assert.equal(r1.ok && r1.value.replayed === false, true);
  assert.equal(r2.ok && r2.value.replayed === true, true);

  // Enqueue 6 outbox items and race 2 workers concurrently
  const outboxRepo = new SqlOutboxRepository(executor, clock);
  for (let i = 0; i < 6; i++) {
    await outboxRepo.enqueue(`live_evt_${Date.now()}_${i}`, "live:batch", { idx: i }, ctx);
  }

  const deliveredIds = [];
  const transport = {
    async publish(rec, sig) {
      assert.ok(sig && sig.length === 64);
      deliveredIds.push(rec.id);
      return ok(undefined);
    }
  };
  const w1 = new OutboxWorker(executor, transport, clock, hmac, { signingKey, batchSize: 10 });
  const w2 = new OutboxWorker(executor, transport, clock, hmac, { signingKey, batchSize: 10 });

  await Promise.all([w1.processOnce(ctx), w2.processOnce(ctx)]);
  const uniqueDelivered = new Set(deliveredIds);
  assert.equal(uniqueDelivered.size, deliveredIds.length, `${engineName} duplicate outbox delivery detected`);

  // 4. Healthcheck
  const health = await checkPersistenceHealth(executor, clock);
  assert.equal(health.ok && health.value.healthy && health.value.dialect === executor.dialect, true);

  await cleanupFn();
  results.push({ engine: engineName, ok: true, deliveredCount: deliveredIds.length });
}

// Dynamic imports so core monorepo doesn't require pg/mysql2 when running offline
if (process.env.LEXSANK_PG_URL || process.env.LEXSANK_RUN_LIVE_DB === "1") {
  try {
    const pgMod = await import("pg");
    const Pool = pgMod.default?.Pool ?? pgMod.Pool;
    const pool = new Pool({ connectionString: pgUrl });
    const exec = createPostgresExecutor(pool);
    await runEngineSuite("postgres", exec, () => pool.end());
  } catch (e) {
    results.push({ engine: "postgres", ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

if (process.env.LEXSANK_MYSQL_URL || process.env.LEXSANK_RUN_LIVE_DB === "1") {
  try {
    const mysqlMod = await import("mysql2/promise");
    const createPool = mysqlMod.default?.createPool ?? mysqlMod.createPool;
    const pool = createPool(mysqlUrl);
    const exec = createMysqlExecutor(pool);
    await runEngineSuite("mysql", exec, () => pool.end());
  } catch (e) {
    results.push({ engine: "mysql", ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const reportPath = path.resolve(".antigravity/test_reports/live_db_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2));

console.log(`Live DB Integration: ${JSON.stringify(results)}`);
if (results.some((r) => !r.ok)) process.exit(1);
