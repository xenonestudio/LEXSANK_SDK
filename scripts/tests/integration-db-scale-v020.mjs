// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { generateEd25519KeyPair, WebCryptoHmacService } from "@lexsank/core-crypto";
import { err, ok } from "@lexsank/core-kernel";
import { BoundedHlcClock, createIdGenerator, ManualClock, MonotonicTelemetryClock } from "@lexsank/core-time";

import { AdaptiveTrustEvaluator, AesGcmCredentialVault } from "@lexsank/core-auth";
import { RolePermissionRegistry } from "@lexsank/core-rbac";
import { applyProfilePatch, projectPublicProfile } from "@lexsank/core-profile";
import { addMoney, allocateMoney, convertMoney } from "@lexsank/core-currency";
import { validateRelationGraph } from "@lexsank/core-relations";
import { computeAddressHash } from "@lexsank/core-address";
import { computeLayoutTreeHash } from "@lexsank/core-layout";
import { computeLineageHash } from "@lexsank/core-identity-media";
import { MultisigReceiptBuilder, OptimisticAuditVerifier } from "@lexsank/core-p2p";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";
import { HdrHistogram, OtlpBatchExporter, SpanRecorder } from "@lexsank/core-telemetry";

import {
  bindPlaceholders,
  checkPersistenceHealth,
  createMysqlExecutor,
  createNodeSqliteExecutor,
  createPostgresExecutor,
  DatabaseOrchestrator,
  OutboxWorker,
  PersistenceAdapterError,
  SqlOutboxRepository,
  withSqlTelemetry
} from "@lexsank/adapter-persistence";
import { TelemetryAuditBridge } from "@lexsank/app-shell";

const results = [];
const metrics = {};

async function suite(name, fn) {
  const t0 = performance.now();
  const detail = await fn();
  results.push({ name, ok: true, ms: Number((performance.now() - t0).toFixed(2)), detail });
}

// 1. Cross-Engine Compatibility Coupling (SQLite real + PostgreSQL + MySQL structural executors)
await suite("Acoplamiento Multi-Motor (SQLite real + Postgres + MySQL + withSqlTelemetry)", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const recorder = new SpanRecorder({ clock: new MonotonicTelemetryClock(clock) });
  const ctx = { tenantId: "t-multi", correlationId: "c-multi" };

  // Postgres structural compatibility
  const pgQueries = [];
  const pgExec = withSqlTelemetry(
    createPostgresExecutor({
      async query(text, values) {
        pgQueries.push({ text, values });
        return { rows: text.includes("SELECT 1") ? [{ ok: 1 }] : [], rowCount: 1 };
      },
      async connect() {
        return {
          async query(text, values) {
            pgQueries.push({ text, values });
            return { rows: [], rowCount: 1 };
          },
          release() {}
        };
      }
    }),
    recorder,
    () => ctx
  );
  const pgHealth = await checkPersistenceHealth(pgExec, clock);
  assert.equal(pgHealth.ok && pgHealth.value.dialect === "postgres", true);
  assert.ok(bindPlaceholders("postgres", "INSERT INTO users (id, email) VALUES (?, ?)").includes("$1, $2"));

  // MySQL structural compatibility
  const mysqlExec = withSqlTelemetry(
    createMysqlExecutor({
      async execute(sql) {
        if (sql.includes("SELECT 1")) return [[{ ok: 1 }], null];
        if (sql.includes("GROUP BY status")) return [[], null];
        return [{ affectedRows: 1 }, null];
      },
      async getConnection() {
        return {
          async execute() { return [{ affectedRows: 1 }, null]; },
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          release() {}
        };
      }
    }),
    recorder,
    () => ctx
  );
  const myHealth = await checkPersistenceHealth(mysqlExec, clock);
  assert.equal(myHealth.ok && myHealth.value.dialect === "mysql", true);

  return { dialectsVerified: ["sqlite", "postgres", "mysql"] };
});

// 2. Full End-to-End Integration + 1,200 Users Fill & Scale Test on Real SQLite
await suite("Llenado e Integración de 1,200 Usuarios (Auth + RBAC + Profile + Currency + Address + Media + Outbox + Audit)", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const clock = new ManualClock(1_700_000_000_000);
  const ids = createIdGenerator(clock);
  const recorder = new SpanRecorder({ clock: new MonotonicTelemetryClock(clock) });
  const spans = [];

  const exec = withSqlTelemetry(
    createNodeSqliteExecutor(db),
    recorder,
    () => ({ tenantId: "scale", correlationId: "scale-batch" }),
    (s) => spans.push(s)
  );
  const orch = new DatabaseOrchestrator(exec, clock, ids);

  const initRes = await orch.initialize([
    {
      version: 1,
      name: "users_and_ledger_v1",
      statementsByDialect: {
        sqlite: [
          `CREATE TABLE app_users (
            tenant_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            version INTEGER NOT NULL,
            display_name TEXT NOT NULL,
            address_hash TEXT NOT NULL,
            avatar_lineage TEXT NOT NULL,
            balance_minor TEXT NOT NULL,
            cred_key_id TEXT NOT NULL,
            cred_iv TEXT NOT NULL,
            cred_cipher TEXT NOT NULL,
            PRIMARY KEY (tenant_id, user_id)
          )`
        ],
        postgres: [],
        mysql: []
      }
    }
  ]);
  assert.equal(initRes.ok, true);

  const vault = new AesGcmCredentialVault({ clock });
  const vaultKey = new Uint8Array(32).fill(11);
  const rbac = new RolePermissionRegistry();
  rbac.register("system_importer", "users:account:create");
  const trust = new AdaptiveTrustEvaluator({ clock });

  const USER_COUNT = 1200;
  const insertHist = new HdrHistogram(1_000_000);

  for (let i = 0; i < USER_COUNT; i++) {
    const t0 = performance.now();
    const tenantId = `tenant-${i % 10}`;
    const userId = `usr-${i}`;
    const ctx = { tenantId, correlationId: `corr-imp-${i}`, actorId: "importer" };

    // RBAC + CARTA gate
    assert.equal(rbac.hasPermission(["system_importer"], "users:account:create"), true);
    const trustRes = trust.evaluateTrustScore({ sessionId: `imp-${i % 10}` }, ctx);
    assert.equal(trustRes.ok && trustRes.value.decision === "allow", true);

    // Profile + Address + Media + Currency + Vault
    const baseProfile = { id: userId, tenantId, version: 0, displayName: "init", preferences: {} };
    const patched = applyProfilePatch(baseProfile, { displayName: `User #${i}` }, ctx);
    assert.equal(patched.ok && patched.value.changed, true);

    const addrHash = await computeAddressHash({
      countryCode: "VE",
      administrativeArea: "Miranda",
      locality: "Caracas",
      postalCode: "1060",
      streetLines: [`Av Principal #${i}`]
    });
    const mediaLineage = await computeLineageHash(addrHash);
    const bal = addMoney(
      { amountMinor: 10_000n, currencyCode: "USD", scale: 2 },
      { amountMinor: BigInt(i * 100), currencyCode: "USD", scale: 2 }
    );
    assert.equal(bal.ok, true);

    const encCred = await vault.encrypt("v1", vaultKey, `pin-${i}-secret`, ctx);
    assert.equal(encCred.ok, true);

    const cmdRes = await orch.runIdempotentCommand(ctx, {
      idempotencyKey: `create-user-${userId}`,
      ttlMs: 300_000,
      execute: async (uow) => {
        if (!patched.ok || !bal.ok || !encCred.ok) {
          return err(new PersistenceAdapterError("DOMAIN_ERR", "Domain prep failed"));
        }
        await uow.tx.execute(
          `INSERT INTO app_users (tenant_id, user_id, version, display_name, address_hash, avatar_lineage, balance_minor, cred_key_id, cred_iv, cred_cipher)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            userId,
            patched.value.profile.version,
            patched.value.profile.displayName,
            addrHash,
            mediaLineage,
            bal.value.amountMinor.toString(),
            encCred.value.keyId,
            encCred.value.ivHex,
            encCred.value.ciphertextHex
          ],
          ctx.signal
        );
        await uow.emitEvent("user:provisioned", { userId, email: `u${i}@lexsank.xyz`, token: "secret-leak-check" });
        return ok({ userId });
      }
    });
    assert.equal(cmdRes.ok && cmdRes.value.replayed === false, true);
    insertHist.record(Math.max(1, Math.round((performance.now() - t0) * 1000)));
  }

  // Verify 1,200 rows in DB + public projection + decrypt credential
  const countRow = await exec.query("SELECT COUNT(*) AS total FROM app_users", []);
  assert.equal(Number(countRow[0]?.total), USER_COUNT);

  const sampleRows = await exec.query("SELECT * FROM app_users WHERE tenant_id = ? AND user_id = ?", ["tenant-5", "usr-555"]);
  assert.equal(sampleRows.length, 1);
  const decSample = await vault.decrypt(
    vaultKey,
    { keyId: String(sampleRows[0].cred_key_id), ivHex: String(sampleRows[0].cred_iv), ciphertextHex: String(sampleRows[0].cred_cipher) },
    { tenantId: "tenant-5", correlationId: "verify-dec" }
  );
  assert.equal(decSample.ok && decSample.value === "pin-555-secret", true);
  assert.ok(projectPublicProfile({ id: "usr-555", tenantId: "tenant-5", version: 1, displayName: "User #555", preferences: { email: "a@b.com" } }, ["preferences"]).preferences.email === "[REDACTED]");

  // Drain all 1,200 Outbox events via HMAC-signed OutboxWorker
  const hmac = new WebCryptoHmacService({ clock });
  const whKey = { keyId: "wh-scale", version: 1, secret: new TextEncoder().encode("scale-webhook-secret-32bytes!!!!") };
  let deliveredTotal = 0;
  const worker = new OutboxWorker(
    exec,
    {
      async publish(rec, sig) {
        assert.ok(sig && sig.length === 64);
        assert.equal(rec.payloadJson.includes("secret-leak-check"), false);
        assert.equal(rec.payloadJson.includes("@lexsank.xyz"), false);
        deliveredTotal++;
        return ok(undefined);
      }
    },
    clock,
    hmac,
    { signingKey: whKey, batchSize: 200 }
  );

  for (let b = 0; b < 6; b++) {
    const batch = await worker.processOnce({ tenantId: "scale", correlationId: `w-${b}` });
    assert.equal(batch.ok && batch.value.delivered === 200, true);
  }
  assert.equal(deliveredTotal, USER_COUNT);

  const health = await checkPersistenceHealth(exec, clock);
  assert.equal(health.ok && health.value.healthy && health.value.outboxCounts.pending === 0, true);

  const snap = insertHist.snapshot();
  metrics.users1200InsertP50Us = snap.p50;
  metrics.users1200InsertP95Us = snap.p95;
  metrics.users1200InsertP99Us = snap.p99;
  return { usersPersisted: USER_COUNT, outboxDelivered: deliveredTotal, p95Us: snap.p95 };
});

// 3. P2P + Currency + Relations + Layout + ImmutableAuditLedger + OTLP Integration
await suite("Integración P2P + Currency + Relations + Layout + AuditLedger (Ed25519) + OTLP", async () => {
  const clock = new ManualClock(1_700_500_000_000);
  const keyA = { keyId: "p2p-a", version: 1, secret: new TextEncoder().encode("p2p-node-a-secret-32bytes!!!!!!!") };
  const keyB = { keyId: "p2p-b", version: 1, secret: new TextEncoder().encode("p2p-node-b-secret-32bytes!!!!!!!") };
  const ctx = { tenantId: "t-int", correlationId: "c-int-1", actorId: "usr-a" };

  // Currency BigInt allocation + conversion
  const split = allocateMoney({ amountMinor: 1000n, currencyCode: "USD", scale: 2 }, [1n, 2n, 3n]);
  const conv = convertMoney({ amountMinor: 1000n, currencyCode: "USD", scale: 2 }, "EUR", 2, 9250n, 4, "HALF_EVEN");
  assert.equal(split.ok && conv.ok && conv.value.amountMinor === 925n, true);

  // Relations + Layout hash
  const rel = validateRelationGraph("u1", [{ id: "r1", fromId: "u1", toId: "u2", kind: "trades_with" }], ctx);
  const layoutHash = await computeLayoutTreeHash({ id: "root", type: "panel", children: [{ id: "c1", type: "badge" }] }, ctx);
  assert.equal(rel.ok && layoutHash.ok, true);

  // P2P Multisig + Optimistic Audit
  const agreement = {
    tenantId: "t-int",
    correlationId: "c-int-1",
    participants: ["A", "B"],
    transfers: [{ assetId: "item-1", fromNodeId: "A", toNodeId: "B", stateVersion: 1 }],
    startedAtMs: 1000,
    completedAtMs: 1120,
    durationMs: 120,
    hlc: new BoundedHlcClock("A", clock).now()
  };
  const builder = new MultisigReceiptBuilder(agreement);
  await builder.signAs("A", keyA, ctx);
  await builder.signAs("B", keyB, ctx);
  const receipt = builder.build();
  assert.equal(receipt.ok, true);

  const auditor = new OptimisticAuditVerifier(
    (id) => (id === "A" ? keyA : id === "B" ? keyB : undefined),
    async () => true,
    clock
  );
  if (receipt.ok) {
    const verdict = await auditor.auditReceipt(receipt.value, ctx);
    assert.equal(verdict.ok && verdict.value.status === "COMMITTED", true);
  }

  // Bridge to ImmutableAuditLedger + OTLP
  const ed = await generateEd25519KeyPair();
  assert.equal(ed.ok, true);
  if (!ed.ok) throw new Error("Ed25519 failed");
  const ledger = new ImmutableAuditLedger(
    new AuditDualSigner({ hmacKey: keyA, ed25519: { keyId: "ed-1", version: 1, keyPair: ed.value } }),
    { clock }
  );
  const bridge = new TelemetryAuditBridge(ledger);
  const bRes = await bridge.commitTelemetryBatch(
    {
      batchId: "b-int",
      tenantId: "t-int",
      generatedAtMs: clock.nowMs(),
      resourceAttributes: { service: "lexsank" },
      spans: [
        {
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          spanId: "00f067aa0ba902b7",
          traceFlags: 1,
          tenantId: "t-int",
          correlationId: "c-int-1",
          name: "p2p:settle",
          kind: "SERVER",
          startTimeMs: 1000,
          endTimeMs: 1120,
          status: { code: "OK" },
          attributes: { "audit.immutable": true },
          events: []
        }
      ],
      metrics: [],
      logs: []
    },
    ctx
  );
  assert.equal(bRes.ok && bRes.value.committedEntries === 1, true);
  assert.equal((await ledger.verifyChain(ctx)).valid, true);

  const otlp = new OtlpBatchExporter({ async send() { return { ok: true, statusCode: 200 }; } }, { tenantId: "t-int", clock });
  otlp.enqueueLog({ timestampMs: clock.nowMs(), tenantId: "t-int", correlationId: "c-int-1", severity: "INFO", body: "settled", attributes: {} });
  assert.equal((await otlp.forceFlush(ctx)).ok, true);

  return { auditHeadHash: ledger.headHash.slice(0, 16) };
});

// 4. Forced Corrupt Data & Error Injection on Database & Integrations
await suite("Datos Corruptos y Fallos Forzados (JSON corrupto, __proto__, AES tampering, SAVEPOINT rollback, AbortSignal, DLQ)", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const clock = new ManualClock(2_000_000);
  const exec = createNodeSqliteExecutor(db);
  const orch = new DatabaseOrchestrator(exec, clock, createIdGenerator(clock));
  await orch.initialize([
    {
      version: 1,
      name: "corrupt_test_tbl",
      statementsByDialect: {
        sqlite: ["CREATE TABLE t_items (id TEXT PRIMARY KEY, val TEXT NOT NULL)"],
        postgres: [],
        mysql: []
      }
    }
  ]);

  const ctx = { tenantId: "t-corrupt", correlationId: "c-corrupt" };

  // A. Truncated/malformed JSON in lexsank_idempotency -> returns normalized Result.err (no crash)
  await exec.execute(
    "INSERT INTO lexsank_idempotency (tenant_id, idem_key, response_json, expires_at_ms) VALUES (?, ?, ?, ?)",
    [ctx.tenantId, "bad-json-key", "{broken-json:::", clock.nowMs() + 60_000]
  );
  const badRead = await orch.runIdempotentCommand(ctx, {
    idempotencyKey: "bad-json-key",
    execute: async () => ok({ never: true })
  });
  assert.equal(badRead.ok === false && badRead.error.code === "SQL_EXECUTION_FAILED", true);

  // B. Prototype pollution stored in DB JSON -> stripped on read
  await exec.execute(
    "INSERT INTO lexsank_idempotency (tenant_id, idem_key, response_json, expires_at_ms) VALUES (?, ?, ?, ?)",
    [ctx.tenantId, "proto-key", '{"__proto__":{"pwned":true},"ok":1}', clock.nowMs() + 60_000]
  );
  const protoRead = await orch.runIdempotentCommand(ctx, {
    idempotencyKey: "proto-key",
    execute: async () => ok({ never: true })
  });
  assert.equal(protoRead.ok && protoRead.value.replayed === true && protoRead.value.value.ok === 1, true);
  assert.equal(({}).pwned, undefined);

  // C. Corrupt AES-GCM ciphertext & cross-tenant AAD mismatch
  const vault = new AesGcmCredentialVault({ clock });
  const key = new Uint8Array(32).fill(3);
  const enc = await vault.encrypt("k1", key, "secret-data", ctx);
  assert.equal(enc.ok, true);
  if (enc.ok) {
    assert.equal((await vault.decrypt(key, { ...enc.value, ciphertextHex: "deadbeef" }, ctx)).error?.code, "VAULT_DECRYPT_FAILED");
    assert.equal((await vault.decrypt(key, enc.value, { tenantId: "other-tenant", correlationId: "c2" })).error?.code, "VAULT_DECRYPT_FAILED");
  }

  // D. SQL_UNIQUE_VIOLATION inside nested SAVEPOINT rolls back only inner work
  await exec.inTransaction(async (outer) => {
    await outer.execute("INSERT INTO t_items (id, val) VALUES (?, ?)", ["k1", "v1"]);
    let innerErr;
    try {
      await outer.inTransaction(async (inner) => {
        await inner.execute("INSERT INTO t_items (id, val) VALUES (?, ?)", ["k2", "v2"]);
        await inner.execute("INSERT INTO t_items (id, val) VALUES (?, ?)", ["k1", "dup"]); // UNIQUE fail
      });
    } catch (e) {
      innerErr = e;
    }
    assert.equal(innerErr?.code, "SQL_UNIQUE_VIOLATION");
  });
  const tRows = await exec.query("SELECT id FROM t_items", []);
  assert.deepEqual(tRows.map((r) => r.id), ["k1"]);

  // E. AbortSignal mid-transaction forces full ROLLBACK
  const ac = new AbortController();
  const abRes = await orch.runAtomic({ ...ctx, signal: ac.signal }, async (uow) => {
    await uow.tx.execute("INSERT INTO t_items (id, val) VALUES (?, ?)", ["k-abort", "v"]);
    ac.abort();
    return ok(true);
  });
  assert.equal(abRes.ok === false && abRes.error.code === "SQL_OPERATION_ABORTED", true);
  assert.equal((await exec.query("SELECT id FROM t_items WHERE id = ?", ["k-abort"])).length, 0);

  // F. Outbox downstream total failure -> dead_letter -> requeueDeadLetter -> delivered
  const outbox = new SqlOutboxRepository(exec, clock);
  await outbox.enqueue("dlq-1", "fail:topic", { a: 1 }, ctx);
  const wFail = new OutboxWorker(
    exec,
    { async publish() { return err(new PersistenceAdapterError("DOWNSTREAM_503", "Service down")); } },
    clock,
    undefined,
    { maxAttempts: 2, backoff: { baseMs: 10, maxMs: 10, jitterFactor: 0 } }
  );
  await wFail.processOnce(ctx);
  clock.advanceBy(50);
  const r2 = await wFail.processOnce(ctx);
  assert.equal(r2.ok && r2.value.deadLettered === 1, true);

  await outbox.requeueDeadLetter("dlq-1");
  const wOk = new OutboxWorker(exec, { async publish() { return ok(undefined); } }, clock);
  const r3 = await wOk.processOnce(ctx);
  assert.equal(r3.ok && r3.value.delivered === 1, true);

  return { corruptCasesVerified: 6 };
});

const reportPath = path.resolve(".antigravity/test_reports/integration_scale_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), metrics, results }, null, 2));

console.log(`Integration & Scale (1,200 Users + Corrupt Data): ${results.length}/${results.length} passed | metrics=${JSON.stringify(metrics)}`);
for (const r of results) {
  console.log(`  - ${r.name}: ${r.ms}ms | ${JSON.stringify(r.detail)}`);
}
