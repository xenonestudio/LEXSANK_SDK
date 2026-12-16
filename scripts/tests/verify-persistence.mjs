// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { WebCryptoHmacService } from "@lexsank/core-crypto";
import { err, ok } from "@lexsank/core-kernel";
import { createIdGenerator, ManualClock, MonotonicTelemetryClock } from "@lexsank/core-time";
import { SpanRecorder } from "@lexsank/core-telemetry";
import {
  bindPlaceholders,
  checkPersistenceHealth,
  createMysqlExecutor,
  createNodeSqliteExecutor,
  createPostgresExecutor,
  DatabaseOrchestrator,
  normalizeDriverError,
  OutboxWorker,
  PERSISTENCE_DDL,
  PersistenceAdapterError,
  SqlIdempotencyRepository,
  SqlMigrationRunner,
  SqlOutboxRepository,
  withSqlTelemetry
} from "@lexsank/adapter-persistence";

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const baseCtx = { tenantId: "tenant-db", correlationId: "corr-db-1", actorId: "usr-1" };

await test("Fase 1: bindPlaceholders y PERSISTENCE_DDL (sqlite, postgres, mysql)", () => {
  assert.equal(bindPlaceholders("sqlite", "SELECT * FROM t WHERE a = ? AND b = ?"), "SELECT * FROM t WHERE a = ? AND b = ?");
  assert.equal(bindPlaceholders("mysql", "SELECT * FROM t WHERE a = ? AND b = ?"), "SELECT * FROM t WHERE a = ? AND b = ?");
  assert.equal(bindPlaceholders("postgres", "SELECT * FROM t WHERE a = ? AND b = ?"), "SELECT * FROM t WHERE a = $1 AND b = $2");
  assert.ok(PERSISTENCE_DDL.sqlite.includes("lexsank_outbox"));
  assert.ok(PERSISTENCE_DDL.postgres.includes("JSONB"));
  assert.ok(PERSISTENCE_DDL.mysql.includes("ENGINE=InnoDB"));
});

await test("Fase 2-4 (SQLite nativo node:sqlite): ensureSchema, idempotencia, rollback atómico y OutboxWorker con HMAC + dead_letter", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const executor = createNodeSqliteExecutor(db);
  const clock = new ManualClock(1_700_000_000_000);
  const ids = createIdGenerator(clock);
  const orchestrator = new DatabaseOrchestrator(executor, clock, ids);

  const schemaRes = await orchestrator.ensureSchema();
  assert.equal(schemaRes.ok, true);

  // 1. runIdempotentCommand: primera ejecución + replay + redacción PII
  let execCount = 0;
  const cmd1 = await orchestrator.runIdempotentCommand(baseCtx, {
    idempotencyKey: "cmd-profile-1",
    ttlMs: 60_000,
    execute: async (uow) => {
      execCount++;
      const ev = await uow.emitEvent("profile:updated", { userId: "u1", password: "secret-password" });
      assert.equal(ev.ok, true);
      return ok({ saved: true, token: "should-be-redacted" });
    }
  });
  assert.equal(cmd1.ok && cmd1.value.replayed === false && execCount === 1, true);

  const cmd2 = await orchestrator.runIdempotentCommand(baseCtx, {
    idempotencyKey: "cmd-profile-1",
    ttlMs: 60_000,
    execute: async () => {
      execCount++;
      return ok({ saved: false });
    }
  });
  assert.equal(cmd2.ok && cmd2.value.replayed === true && execCount === 1, true);
  if (cmd2.ok) {
    assert.equal(cmd2.value.value.token, "[REDACTED]");
  }

  // 2. Rollback atómico ante error de negocio (no debe quedar evento en outbox)
  const failRes = await orchestrator.runAtomic(baseCtx, async (uow) => {
    await uow.emitEvent("order:ghost", { orderId: "ghost-1" });
    return err(new PersistenceAdapterError("DOMAIN_REJECTED", "Simulated failure"));
  });
  assert.equal(failRes.ok, false);
  const ghostRows = await executor.query("SELECT * FROM lexsank_outbox WHERE topic = ?", ["order:ghost"]);
  assert.equal(ghostRows.length, 0);

  // 3. OutboxWorker con firma HMAC-SHA256 verificable
  const hmac = new WebCryptoHmacService({ clock });
  const signingKey = { keyId: "outbox-k1", version: 1, secret: new TextEncoder().encode("outbox-signing-secret-32bytes!!") };
  const published = [];

  const worker = new OutboxWorker(
    executor,
    {
      async publish(record, signatureHex) {
        published.push({ record, signatureHex });
        return ok(undefined);
      }
    },
    clock,
    hmac,
    { signingKey, maxAttempts: 2 }
  );

  const batch1 = await worker.processOnce(baseCtx);
  assert.equal(batch1.ok && batch1.value.claimed === 1 && batch1.value.delivered === 1, true);
  assert.equal(published.length, 1);
  assert.ok(published[0].signatureHex && published[0].signatureHex.length === 64);

  const sigCheck = await hmac.verifyHex(signingKey, published[0].record.payloadJson, published[0].signatureHex, baseCtx);
  assert.equal(sigCheck.ok && sigCheck.value === true, true);
  assert.equal(published[0].record.payloadJson.includes("secret-password"), false);

  // 4. Reintentos agotados -> dead_letter
  await orchestrator.runAtomic(baseCtx, async (uow) => {
    await uow.emitEvent("billing:fail", { amount: 100 });
    return ok(undefined);
  });

  const failingWorker = new OutboxWorker(
    executor,
    {
      async publish() {
        return err(new PersistenceAdapterError("WEBHOOK_503", "Downstream unavailable"));
      }
    },
    clock,
    undefined,
    { maxAttempts: 2, backoff: { baseMs: 100, maxMs: 100, jitterFactor: 0 } }
  );

  const f1 = await failingWorker.processOnce(baseCtx);
  assert.equal(f1.ok && f1.value.retried === 1 && f1.value.deadLettered === 0, true);
  clock.advanceBy(200);
  const f2 = await failingWorker.processOnce(baseCtx);
  assert.equal(f2.ok && f2.value.retried === 0 && f2.value.deadLettered === 1, true);

  const deadRows = await executor.query("SELECT status, attempts FROM lexsank_outbox WHERE topic = ?", ["billing:fail"]);
  assert.equal(deadRows[0]?.status, "dead_letter");
  assert.equal(Number(deadRows[0]?.attempts), 2);
});

await test("Fase 2-3 (PostgreSQL driver): placeholders $1/$2, FOR UPDATE SKIP LOCKED y release()", async () => {
  const queries = [];
  let released = false;
  const mockClient = {
    async query(text, values) {
      queries.push({ text: text.trim(), values });
      return { rows: [], rowCount: 1 };
    },
    release() {
      released = true;
    }
  };
  const pgExec = createPostgresExecutor({
    ...mockClient,
    async connect() {
      return mockClient;
    }
  });

  const clock = new ManualClock(5000);
  await pgExec.inTransaction(async (tx) => {
    const outbox = new SqlOutboxRepository(tx, clock);
    const res = await outbox.claimDueBatch(10, baseCtx);
    assert.equal(res.ok, true);
  });

  assert.equal(released, true);
  assert.ok(queries.some((q) => q.text.includes("FOR UPDATE SKIP LOCKED") && q.text.includes("$1")));
});

await test("Fase 2-3 (MySQL driver): ON DUPLICATE KEY UPDATE, commit/rollback y release()", async () => {
  const queries = [];
  let committed = false;
  let released = false;
  const mockConn = {
    async execute(sql, values) {
      queries.push({ sql: sql.trim(), values });
      return [{ affectedRows: 1 }, null];
    },
    async beginTransaction() {},
    async commit() {
      committed = true;
    },
    async rollback() {},
    release() {
      released = true;
    }
  };
  const mysqlExec = createMysqlExecutor({
    execute: mockConn.execute,
    async getConnection() {
      return mockConn;
    }
  });

  const clock = new ManualClock(5000);
  await mysqlExec.inTransaction(async (tx) => {
    const idem = new SqlIdempotencyRepository(tx, clock);
    const res = await idem.set("k-mysql", { secret: "x", ok: true }, 1000, baseCtx);
    assert.equal(res.ok, true);
  });

  assert.equal(committed, true);
  assert.equal(released, true);
  assert.ok(queries.some((q) => q.sql.includes("ON DUPLICATE KEY UPDATE")));
});

await test("Fase 2 avanzada: SAVEPOINT anidado, AbortSignal pre-COMMIT y normalizeDriverError multi-motor", async () => {
  // 1. normalizeDriverError across all 3 engines
  assert.equal(normalizeDriverError("postgres", { code: "23505" }, "execute").code, "SQL_UNIQUE_VIOLATION");
  assert.equal(normalizeDriverError("mysql", { code: "ER_DUP_ENTRY" }, "execute").code, "SQL_UNIQUE_VIOLATION");
  assert.equal(normalizeDriverError("sqlite", new Error("UNIQUE constraint failed: t.id"), "execute").code, "SQL_UNIQUE_VIOLATION");
  assert.equal(normalizeDriverError("postgres", { code: "40P01" }, "transaction").code, "SQL_DEADLOCK_OR_BUSY");
  assert.equal(normalizeDriverError("mysql", { code: "ER_LOCK_DEADLOCK" }, "transaction").code, "SQL_DEADLOCK_OR_BUSY");
  assert.equal(normalizeDriverError("sqlite", { code: "SQLITE_BUSY" }, "query").code, "SQL_DEADLOCK_OR_BUSY");

  // 2. Real SQLite nested SAVEPOINT partial rollback + UNIQUE violation normalization
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = createNodeSqliteExecutor(db);
  await exec.execute("CREATE TABLE items (id TEXT PRIMARY KEY)", []);

  await exec.inTransaction(async (tx) => {
    await tx.execute("INSERT INTO items (id) VALUES (?)", ["outer-ok"]);
    let nestedErr;
    try {
      await tx.inTransaction(async (innerTx) => {
        await innerTx.execute("INSERT INTO items (id) VALUES (?)", ["inner-rolled-back"]);
        await innerTx.execute("INSERT INTO items (id) VALUES (?)", ["outer-ok"]); // triggers UNIQUE violation
      });
    } catch (e) {
      nestedErr = e;
    }
    assert.equal(nestedErr?.code, "SQL_UNIQUE_VIOLATION");
  });

  const rows = await exec.query("SELECT id FROM items", []);
  assert.deepEqual(rows.map((r) => r.id), ["outer-ok"]);

  // 3. AbortSignal triggered right before COMMIT forces ROLLBACK
  const ac = new AbortController();
  let abortErr;
  try {
    await exec.inTransaction(async () => {
      await exec.execute("INSERT INTO items (id) VALUES (?)", ["aborted-row"]);
      ac.abort();
    }, ac.signal);
  } catch (e) {
    abortErr = e;
  }
  assert.equal(abortErr?.code, "SQL_OPERATION_ABORTED");
  const afterAbort = await exec.query("SELECT id FROM items", []);
  assert.deepEqual(afterAbort.map((r) => r.id), ["outer-ok"]);
});

await test("Fase 3 avanzada: SqlMigrationRunner (drift detection), aislamiento multi-tenant, TTL, requeueDeadLetter y pruneDelivered", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = createNodeSqliteExecutor(db);
  const clock = new ManualClock(100_000);
  const runner = new SqlMigrationRunner(exec, clock);

  const migs = [
    {
      version: 1,
      name: "create_app_profiles",
      statementsByDialect: {
        sqlite: ["CREATE TABLE app_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL)"],
        postgres: ["CREATE TABLE app_profiles (id VARCHAR(64) PRIMARY KEY, name TEXT NOT NULL)"],
        mysql: ["CREATE TABLE app_profiles (id VARCHAR(64) PRIMARY KEY, name TEXT NOT NULL)"]
      }
    }
  ];

  const m1 = await runner.migrate(migs);
  assert.equal(m1.ok && m1.value.appliedVersions.length === 1 && m1.value.skippedVersions.length === 0, true);

  const m2 = await runner.migrate(migs);
  assert.equal(m2.ok && m2.value.appliedVersions.length === 0 && m2.value.skippedVersions.length === 1, true);

  // Migration drift detection
  const drift = await runner.migrate([{ ...migs[0], name: "tampered_name" }]);
  assert.equal(drift.ok === false && drift.error.code === "MIGRATION_DRIFT_DETECTED", true);

  // Multi-tenant idempotency isolation + TTL expiration + empty key validation
  const idem = new SqlIdempotencyRepository(exec, clock);
  const ctxA = { tenantId: "tenantA", correlationId: "cA" };
  const ctxB = { tenantId: "tenantB", correlationId: "cB" };

  assert.equal((await idem.get("   ", ctxA)).ok, false);
  await idem.set("shared-key", { owner: "A" }, 1000, ctxA);
  const readB = await idem.get("shared-key", ctxB);
  assert.equal(readB.ok && readB.value === undefined, true);
  const readA = await idem.get("shared-key", ctxA);
  assert.equal(readA.ok && readA.value?.owner === "A", true);

  clock.advanceBy(1500);
  const expiredA = await idem.get("shared-key", ctxA);
  assert.equal(expiredA.ok && expiredA.value === undefined, true);

  // Outbox requeueDeadLetter + pruneDelivered
  const outbox = new SqlOutboxRepository(exec, clock);
  await outbox.enqueue("evt-dlq", "test:dlq", { ok: true }, ctxA);
  await outbox.markRetryOrDeadLetter("evt-dlq", 5, 5, clock.nowMs() + 1000, "fatal");
  const reqRes = await outbox.requeueDeadLetter("evt-dlq");
  assert.equal(reqRes.ok && reqRes.value === true, true);

  await outbox.markDelivered("evt-dlq");
  clock.advanceBy(5000);
  const pruned = await outbox.pruneDelivered(1000);
  assert.equal(pruned.ok && pruned.value === 1, true);
});

await test("Fase 4 avanzada: initialize, runMaintenance, recoverStaleProcessing y cancelación limpia de runLoop", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = createNodeSqliteExecutor(db);
  const clock = new ManualClock(500_000);
  const ids = createIdGenerator(clock);
  const orch = new DatabaseOrchestrator(exec, clock, ids);

  const initRes = await orch.initialize();
  assert.equal(initRes.ok, true);

  // 1. Seed expired idempotency + old delivered outbox -> runMaintenance prunes both
  await orch.runIdempotentCommand(baseCtx, {
    idempotencyKey: "maint-key",
    ttlMs: 1000,
    execute: async (uow) => {
      await uow.emitEvent("maint:ev", { ok: true });
      return ok({ done: true });
    }
  });

  const worker = new OutboxWorker(exec, { async publish() { return ok(undefined); } }, clock, undefined, {
    staleLockTimeoutMs: 10_000,
    pollIntervalMs: 50
  });
  await worker.processOnce(baseCtx);

  clock.advanceBy(20_000);
  const maint = await orch.runMaintenance(5_000);
  assert.equal(maint.ok && maint.value.prunedIdempotencyRows === 1 && maint.value.prunedOutboxRows === 1, true);

  // 2. recoverStaleProcessing rescues orphaned 'processing' row
  const outbox = new SqlOutboxRepository(exec, clock);
  await outbox.enqueue("stale-1", "test:stale", { x: 1 }, baseCtx);
  await outbox.claimDueBatch(10, baseCtx); // now status='processing' at t=520_000
  clock.advanceBy(15_000); // > staleLockTimeoutMs (10_000)
  const recovered = await worker.recoverStaleProcessing();
  assert.equal(recovered.ok && recovered.value === 1, true);

  // 3. runLoop exits cleanly on AbortController.abort()
  const ac = new AbortController();
  const loopPromise = worker.runLoop({ ...baseCtx, signal: ac.signal });
  setTimeout(() => ac.abort(), 30);
  await loopPromise;
  const rows = await exec.query("SELECT status FROM lexsank_outbox WHERE id = ?", ["stale-1"]);
  assert.equal(rows[0]?.status, "delivered");
});

await test("Fase 6: withSqlTelemetry (sin fuga de params) y checkPersistenceHealth", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const clock = new ManualClock(900_000);
  const recorder = new SpanRecorder({ clock: new MonotonicTelemetryClock(clock) });
  const spans = [];

  const rawExec = createNodeSqliteExecutor(db);
  const trackedExec = withSqlTelemetry(rawExec, recorder, () => baseCtx, (s) => spans.push(s));
  const orch = new DatabaseOrchestrator(trackedExec, clock, createIdGenerator(clock));

  await orch.initialize();
  await orch.runAtomic(baseCtx, async (uow) => {
    await uow.emitEvent("health:pending", { secret: "must-not-leak" });
    return ok(undefined);
  });

  const outbox = new SqlOutboxRepository(trackedExec, clock);
  await outbox.enqueue("dlq-health", "health:dlq", { ok: false }, baseCtx);
  await outbox.markRetryOrDeadLetter("dlq-health", 5, 5, clock.nowMs() + 1000, "err");

  const health = await checkPersistenceHealth(trackedExec, clock);
  assert.equal(health.ok, true);
  if (health.ok) {
    assert.equal(health.value.healthy, true);
    assert.equal(health.value.dialect, "sqlite");
    assert.equal(health.value.outboxCounts.pending, 1);
    assert.equal(health.value.outboxCounts.deadLetter, 1);
  }

  assert.ok(spans.length > 0);
  const serializedSpans = JSON.stringify(spans);
  assert.equal(serializedSpans.includes("must-not-leak"), false);
  assert.ok(spans.some((s) => s.name === "db:sqlite:transaction" && s.attributes["db.status"] === "committed"));
});

await test("Regresiones Fase 6+: lexer bindPlaceholders, mutex SQLite concurrente, SQL drift, anti-__proto__ y Resiliencia Worker", async () => {
  // 1. bindPlaceholders ignores ? inside strings & comments
  const pgSql = bindPlaceholders(
    "postgres",
    "SELECT 'why?' AS q, \"col?\" FROM t -- comment ?\n /* block ? */ WHERE a = ? AND b = ?"
  );
  assert.equal(
    pgSql,
    "SELECT 'why?' AS q, \"col?\" FROM t -- comment ?\n /* block ? */ WHERE a = $1 AND b = $2"
  );

  // 2. Concurrent SQLite root transactions are isolated (tx1 rollback does NOT revert tx2)
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = createNodeSqliteExecutor(db);
  const clock = new ManualClock(1_000_000);
  const runner = new SqlMigrationRunner(exec, clock);
  await runner.ensureBaseSchema();
  await exec.execute("CREATE TABLE concurrent_items (id TEXT PRIMARY KEY)", []);

  const p1 = exec
    .inTransaction(async (tx) => {
      await tx.execute("INSERT INTO concurrent_items (id) VALUES (?)", ["from-tx1"]);
      await new Promise((r) => setTimeout(r, 15));
      throw new Error("force-tx1-rollback");
    })
    .catch(() => "rolled_back");

  const p2 = exec.inTransaction(async (tx) => {
    await tx.execute("INSERT INTO concurrent_items (id) VALUES (?)", ["from-tx2"]);
    return "committed";
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, "rolled_back");
  assert.equal(r2, "committed");
  const cRows = await exec.query("SELECT id FROM concurrent_items", []);
  assert.deepEqual(cRows.map((r) => r.id), ["from-tx2"]);

  // 3. Anti-__proto__ reviver on tampered DB JSON
  await exec.execute(
    "INSERT INTO lexsank_idempotency (tenant_id, idem_key, response_json, expires_at_ms) VALUES (?, ?, ?, ?)",
    [baseCtx.tenantId, "tampered-key", '{"__proto__":{"polluted":true},"safe":1}', clock.nowMs() + 60_000]
  );
  const idem = new SqlIdempotencyRepository(exec, clock);
  const tamRes = await idem.get("tampered-key", baseCtx);
  assert.equal(tamRes.ok && tamRes.value?.safe === 1 && tamRes.value?.polluted === undefined, true);
  assert.equal(({}).polluted, undefined);

  // 4. Migration drift when SQL statements change even if name stays identical
  const mOrig = [{ version: 1, name: "init", statementsByDialect: { sqlite: ["CREATE TABLE m1 (id TEXT)"], postgres: [], mysql: [] } }];
  assert.equal((await runner.migrate(mOrig)).ok, true);
  const mAltered = [{ version: 1, name: "init", statementsByDialect: { sqlite: ["CREATE TABLE m1 (id INT)"], postgres: [], mysql: [] } }];
  const sqlDrift = await runner.migrate(mAltered);
  assert.equal(sqlDrift.ok === false && sqlDrift.error.code === "MIGRATION_DRIFT_DETECTED", true);

  // 5. OutboxWorker.processOnce catches DB connection failure instead of throwing
  const brokenExec = {
    dialect: "postgres",
    async query() { throw Object.assign(new Error("conn refused"), { code: "ECONNREFUSED" }); },
    async execute() { throw Object.assign(new Error("conn refused"), { code: "ECONNREFUSED" }); },
    async inTransaction() { throw Object.assign(new Error("conn refused"), { code: "ECONNREFUSED" }); }
  };
  const resilientWorker = new OutboxWorker(brokenExec, { async publish() { return ok(undefined); } }, clock);
  const outRes = await resilientWorker.processOnce(baseCtx);
  assert.equal(outRes.ok === false && outRes.error.code === "SQL_CONNECTION_FAILED", true);
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = { timestamp: new Date().toISOString(), total: results.length, passed, failedCount: failed.length, failed };

const reportPath = path.resolve(".antigravity/test_reports/persistence_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Persistence Tests: ${passed}/${results.length} passed`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
