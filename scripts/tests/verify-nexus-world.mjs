// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { NexusWorldRuntime } from "../../packages/level-3/nexus-world-runtime/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "l3-world-1" };
const clock = new FixedClock(12_000_000);
const hlc = new BoundedHlcClock("nexus-world", clock);

const rt = new NexusWorldRuntime("mmorpg", "world-seed-99", hlc, clock);
assert.equal(rt.registerZone("capital").ok, true);

const t1 = await rt.step({ zoneId: "capital", elapsedMs: 50, cameraDistanceToHeroMeters: 40 }, ctx);
assert.equal(t1.ok, true);
assert.equal(t1.value.activeLod, "LOD0_FULL");
assert.equal(t1.value.worldDigestHex.length, 64);

const t2 = await rt.step({ zoneId: "capital", elapsedMs: 50, cameraDistanceToHeroMeters: 400 }, ctx);
assert.equal(t2.ok, true);
assert.equal(t2.value.activeLod, "LOD2_RAILS");
assert.ok(t2.value.tick > t1.value.tick);

rt.dispose();
console.log("PASS: nexus-world-runtime L3 composition (world-frames + net-sync + weather + vehicles + diagnostics)");
