// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { NexusServerRuntime } from "../../packages/level-3/nexus-server-runtime/dist/index.js";

const ctxA = { tenantId: "tenant-a", correlationId: "srv-1" };
const ctxB = { tenantId: "tenant-b", correlationId: "srv-2" };
const hlc = new BoundedHlcClock("srv-node-1", new FixedClock(99_000_000));
const server = new NexusServerRuntime(hlc);

assert.equal(server.createRoom("match-1", "tenant-a", 2).ok, true);
assert.equal(server.createRoom("match-1", "tenant-a", 2).error?.code, "ROOM_ALREADY_EXISTS");

assert.equal(server.joinRoom("match-1", "p1", ctxB).error?.code, "TENANT_MISMATCH");
assert.equal(server.joinRoom("match-1", "p1", ctxA).value, 1);
assert.equal(server.joinRoom("match-1", "p2", ctxA).value, 2);
assert.equal(server.joinRoom("match-1", "p3", ctxA).error?.code, "ROOM_FULL");

assert.equal((await server.submitTickInput("match-1", { playerId: "p9", tick: 1, input: { x: 1 } }, ctxA)).error?.code, "PLAYER_NOT_IN_ROOM");
assert.equal((await server.submitTickInput("match-1", { playerId: "p1", tick: 1, input: { x: 1 } }, ctxA)).ok, true);
assert.equal((await server.submitTickInput("match-1", { playerId: "p2", tick: 2, input: { x: 2 } }, ctxA)).ok, true);
assert.equal((await server.submitTickInput("match-1", { playerId: "p1", tick: 2, input: { x: 9 } }, ctxA)).error?.code, "REPLAY_INVALID");

const summary = await server.exportAndVerifyRoom("match-1", ctxA);
assert.equal(summary.ok && summary.value.frameCount === 2 && summary.value.playerCount === 2, true);
assert.equal(server.leaveRoom("match-1", "p2", ctxA).value, 1);

console.log("PASS: nexus-server-runtime L3 authoritative rooms + tenant isolation + replay chain");
