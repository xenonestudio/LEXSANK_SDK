// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  computeHeapFragmentationPct,
  DEFAULT_MCU_PROFILES,
  evaluateDegradationPlan,
  FixedBufferPool
} from "../../packages/level-1/core-opt/dist/index.js";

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

await test("FixedBufferPool: acquire, exhaust, idempotent release & zeroize", async () => {
  const pool = new FixedBufferPool(2, 16);
  const b1 = pool.acquire();
  const b2 = pool.acquire();
  assert.equal(b1.ok && b2.ok, true);
  assert.equal(pool.available, 0);

  const b3 = pool.acquire();
  assert.equal(b3.ok, false);
  assert.equal(b3.error.code, "OPT_POOL_EXHAUSTED");

  b1.value.buffer[0] = 0xff;
  b1.value.release();
  b1.value.release(); // idempotent
  assert.equal(pool.available, 1);

  const reused = pool.acquire();
  assert.equal(reused.ok, true);
  assert.equal(reused.value.buffer[0], 0); // zeroized on release
});

await test("MCU degradation plan: nominal, throttled, compressed, shedding & stack safe-mode", async () => {
  const clock = new FixedClock(9_000);
  const esp32 = DEFAULT_MCU_PROFILES["mcu-esp32"];
  const avr = DEFAULT_MCU_PROFILES["mcu-avr"];

  const nom = evaluateDegradationPlan(esp32, { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 110_000, freeStackBytes: 16_000, capturedAtMs: 0 }, clock);
  assert.equal(nom.mode, "nominal");

  const comp = evaluateDegradationPlan(esp32, { freeHeapBytes: 50_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 45_000, freeStackBytes: 16_000, capturedAtMs: 0 }, clock);
  assert.equal(comp.mode, "compressed");
  assert.equal(comp.enableCompression, true);

  const avrMod = evaluateDegradationPlan(avr, { freeHeapBytes: 400, totalHeapBytes: 1_536, largestFreeBlockBytes: 400, freeStackBytes: 512, capturedAtMs: 0 }, clock);
  assert.equal(avrMod.enableCompression, false); // AVR disables dynamic compression

  assert.equal(computeHeapFragmentationPct({ freeHeapBytes: 100, totalHeapBytes: 200, largestFreeBlockBytes: 50, freeStackBytes: 100, capturedAtMs: 0 }), 50);
  const fragShed = evaluateDegradationPlan(esp32, { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 60_000, freeStackBytes: 16_000, capturedAtMs: 0 }, clock);
  assert.equal(fragShed.mode, "shedding");
  assert.equal(fragShed.reason, "HEAP_FRAGMENTATION_CRITICAL");

  const stackSafe = evaluateDegradationPlan(esp32, { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 110_000, freeStackBytes: 1_024, capturedAtMs: 0 }, clock);
  assert.equal(stackSafe.mode, "safe-mode");
  assert.equal(stackSafe.reason, "STACK_GUARD_TRIGGERED");
});

console.log(`\nOpt Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
