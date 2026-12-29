// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  batchStream,
  createChunkStream,
  filterStream,
  mapStream,
  StreamMulticast,
  takeStream
} from "../../packages/level-1/core-stream/dist/index.js";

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

await test("Lazy operators: map -> filter -> take -> batch", async () => {
  const clock = new FixedClock(1_000);
  const s0 = createChunkStream([1, 2, 3, 4, 5, 6, 7], clock);
  const s1 = mapStream((n) => n * 10)(s0);
  const s2 = filterStream((n) => n >= 20)(s1);
  const s3 = takeStream(4)(s2);
  const s4 = batchStream(2)(s3);

  const batches = [];
  for await (const chunk of s4) batches.push(chunk.payload);
  assert.deepEqual(batches, [[20, 30], [40, 50]]);
});

await test("StreamMulticast: fan-out, maxSubscribers & subscriber fault isolation", async () => {
  const mc = new StreamMulticast({ clock: new FixedClock(2_000), maxSubscribers: 2 });
  const received = [];

  const sub1 = mc.subscribe((c) => { received.push(c.payload); });
  const sub2 = mc.subscribe(() => { throw new Error("boom"); });
  assert.equal(sub1.ok && sub2.ok, true);

  const sub3 = mc.subscribe(() => {});
  assert.equal(sub3.ok, false);
  assert.equal(sub3.error.code, "MAX_SUBSCRIBERS_EXCEEDED");

  await mc.publish("alpha");
  assert.deepEqual(received, ["alpha"]);
  assert.equal(mc.stats().consumed, 1);
  assert.equal(mc.stats().dropped, 1);

  await sub1.value.unsubscribe();
  assert.equal(sub1.value.active, false);
  mc.close();
});

console.log(`\nStream Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
