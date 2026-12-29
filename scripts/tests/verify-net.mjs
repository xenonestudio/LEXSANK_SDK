// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  computeDeterministicJitterBackoff,
  HostPacingGuard,
  NetProtocolMultiplexer
} from "../../packages/level-1/core-net/dist/index.js";

const b1 = computeDeterministicJitterBackoff(3, { baseDelayMs: 100, maxDelayMs: 2000, jitterRatio: 0.25, seed: 77 });
const b2 = computeDeterministicJitterBackoff(3, { baseDelayMs: 100, maxDelayMs: 2000, jitterRatio: 0.25, seed: 77 });
assert.equal(b1, b2);
assert.ok(b1 >= 400 && b1 <= 500);

const clock = new ManualClock(1000);
const guard = new HostPacingGuard({ minIntervalMs: 100, maxConcurrentPerHost: 1, banCooldownMs: 5000 }, clock);
const lease = guard.acquire("api.example.test");
assert.equal(lease.ok, true);
assert.equal(guard.acquire("api.example.test").error.code, "NET_RATE_LIMITED");
lease.value();
assert.equal(guard.acquire("api.example.test").error.code, "NET_RATE_LIMITED");
clock.advanceBy(150);
guard.reportBlockSignal("api.example.test");
assert.equal(guard.acquire("api.example.test").error.code, "NET_HOST_COOLDOWN");
clock.advanceBy(6000);
assert.equal(guard.acquire("api.example.test").ok, true);

const mux = new NetProtocolMultiplexer(["http2", "ws"], 2);
const c1 = mux.openChannel("sync", ["quic", "http2"]);
assert.equal(c1.ok && c1.value.protocol === "http2", true);
assert.equal(mux.openChannel("events", ["ws"]).ok, true);
assert.equal(mux.openChannel("extra", ["ws"]).error.code, "NET_MUX_FULL");
assert.equal(mux.closeChannel(c1.value.id), true);
assert.equal(mux.activeChannels, 1);
console.log("Net Suite: 1 passed, 0 failed");
