// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  IndexedDbStorageAdapter,
  InMemoryIndexedDbBackend
} from "../../packages/adapters/storage-indexeddb/dist/index.js";

const backend = new InMemoryIndexedDbBackend();
const adapter = new IndexedDbStorageAdapter(backend, new FixedClock(1_000_000));
const ctxA = { tenantId: "tenant-a", correlationId: "c1" };
const ctxB = { tenantId: "tenant-b", correlationId: "c2" };

// Put / Get with canonical serialization
assert.equal((await adapter.put("cache", "k1", { b: 2, a: 1 }, ctxA)).ok, true);
const gotA = await adapter.get("cache", "k1", ctxA);
assert.equal(gotA.ok && gotA.value?.value.a === 1 && gotA.value?.value.b === 2, true);

// Cross-tenant isolation
const gotB = await adapter.get("cache", "k1", ctxB);
assert.equal(gotB.ok && gotB.value === null, true);

// Reject delimiter injection in tenantId/namespace
assert.equal((await adapter.put("bad:ns", "k", {}, ctxA)).error.code, "IDB_INVALID_KEY");

// List & delete
await adapter.put("cache", "k2", { x: true }, ctxA);
const listA = await adapter.list("cache", ctxA);
assert.equal(listA.ok && listA.value.length === 2, true);
assert.equal((await adapter.delete("cache", "k1", ctxA)).ok, true);
assert.equal((await adapter.list("cache", ctxA)).value.length, 1);

console.log("Adapter Storage IndexedDB Suite: 1 passed, 0 failed");
