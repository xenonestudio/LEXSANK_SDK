// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { InMemoryCoreStore, StoreError } from "../../packages/level-1/core-store/dist/index.js";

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

await test("InMemoryCoreStore: OCC, etag, WAL, Outbox, secondary index & rollback", async () => {
  const clock = new FixedClock(5_000);
  const store = new InMemoryCoreStore({ clock, limits: { maxRecordBytes: 1024, maxBatchOps: 5 } });
  store.registerIndex("users", "byRole", (u) => u.role);

  const tx1 = await store.transact(async (tx) => {
    const p1 = await tx.put("users", "u1", { name: "Ada", role: "admin" }, 0);
    if (!p1.ok) return p1;
    tx.emitOutbox("user.created", { id: "u1" });
    return ok(undefined);
  });
  assert.equal(tx1.ok, true);

  const rec = await store.get("users", "u1");
  assert.equal(rec.ok && rec.value.version, 1);
  assert.equal(rec.value.etag.length, 64);
  assert.equal(store.getWalEntries().length, 1);
  assert.equal(store.getOutboxEntries().length, 1);

  const admins = await store.query("users", "byRole", "admin");
  assert.equal(admins.ok && admins.value.length, 1);

  // OCC conflict rejects & rolls back entire transaction
  const txBad = await store.transact(async (tx) => {
    await tx.put("users", "u2", { name: "Bob", role: "user" }, 0);
    return err(new StoreError("TX_FAILED", "forced rollback"));
  });
  assert.equal(txBad.ok, false);
  assert.equal((await store.get("users", "u2")).value, null);

  const conflict = await store.transact(async (tx) => {
    return tx.delete("users", "u1", 99);
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "VERSION_CONFLICT");
});

console.log(`\nStore Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
