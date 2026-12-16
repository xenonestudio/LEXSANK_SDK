// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { canonicalJson, redactObject } from "../../packages/level-0/core-canonical/dist/index.js";
import { SECURITY_LEVEL } from "../../packages/level-0/core-kernel/dist/index.js";
import { MlsCompartmentRegistry, MlsPolicyEngine } from "../../packages/level-1/core-rbac/dist/index.js";
import { DdilOutboxQueue, HybridLogicalClock } from "../../packages/level-1/core-p2p/dist/index.js";
import { TrafficShaper } from "../../packages/level-1/core-transport/dist/index.js";

class SeededRng {
  constructor(seed = 0x51a7b3c9) {
    this.state = seed >>> 0;
  }
  nextU32() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  nextInt(maxExclusive) {
    return maxExclusive <= 0 ? 0 : this.nextU32() % maxExclusive;
  }
  nextBytes(length) {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      out[i] = this.nextU32() & 0xff;
    }
    return out;
  }
}

const seedArg = process.argv.find((a) => a.startsWith("--seed="));
const iterArg = process.argv.find((a) => a.startsWith("--iterations="));
const seed = seedArg ? Number.parseInt(seedArg.slice(7), 10) : 0x20261216;
const iterations = iterArg ? Number.parseInt(iterArg.slice(13), 10) : 2500;

const rng = new SeededRng(seed);
const t0 = performance.now();

// 1. Fuzz TrafficShaper (padded & constant-rate) — zero uncaught throws, exact roundtrip for valid lengths
const paddedShaper = new TrafficShaper({ profile: "padded", fixedFrameBytes: 256 });
const constShaper = new TrafficShaper({ profile: "constant-rate", fixedFrameBytes: 256 });

for (let i = 0; i < iterations; i++) {
  const randomBuf = rng.nextBytes(rng.nextInt(320));
  const shaped = paddedShaper.shapePayload(randomBuf);
  if (randomBuf.byteLength <= 254) {
    assert.equal(shaped.ok, true);
    if (shaped.ok) {
      assert.equal(shaped.value.byteLength, 256);
      const unshaped = paddedShaper.unshapePayload(shaped.value);
      assert.equal(unshaped.ok, true);
      if (unshaped.ok) {
        assert.deepEqual(unshaped.value, randomBuf);
      }
    }
  } else {
    assert.equal(shaped.ok, false);
  }

  // Malformed raw frames must never throw
  const malformed = rng.nextBytes(rng.nextInt(300));
  const res = constShaper.unshapePayload(malformed);
  assert.equal(typeof res.ok, "boolean");
}

// 2. Fuzz canonicalJson & redactObject against prototype pollution & key-order variance
for (let i = 0; i < iterations; i++) {
  const keys = ["alpha", "beta", "gamma", "password", "token", "secretKey"];
  const objA = {};
  const objB = {};
  const shuffled = [...keys].sort(() => rng.nextInt(3) - 1);

  for (const k of keys) {
    objA[k] = `val-${rng.nextInt(1000)}`;
  }
  for (const k of shuffled) {
    objB[k] = objA[k];
  }

  assert.equal(canonicalJson(objA), canonicalJson(objB));
  const redacted = redactObject(objA);
  assert.equal(Object.prototype.hasOwnProperty.call(redacted, "__proto__"), false);
  assert.equal(redacted.password, "[REDACTED]");
  assert.equal(redacted.token, "[REDACTED]");
}

// 3. Fuzz MlsPolicyEngine with compiled bitmasks vs raw compartment arrays
const registry = new MlsCompartmentRegistry();
const mls = new MlsPolicyEngine();
const allComps = ["pii", "keys", "audit", "tenant-a", "tenant-b"];

for (let i = 0; i < iterations; i++) {
  const sComps = allComps.filter(() => rng.nextInt(2) === 1);
  const oComps = allComps.filter(() => rng.nextInt(2) === 1);
  const sRaw = { level: rng.nextInt(5), compartments: sComps };
  const oRaw = { level: rng.nextInt(5), compartments: oComps };
  const sCompiled = registry.compileLabel(sRaw);
  const oCompiled = registry.compileLabel(oRaw);

  // Equivalence invariant: bitmask evaluation === array evaluation
  assert.equal(mls.canRead(sCompiled, oCompiled), mls.canRead(sRaw, oRaw));
  assert.equal(mls.canWrite(sCompiled, oCompiled), mls.canWrite(sRaw, oRaw));
}

// 4. Fuzz DdilOutboxQueue under random enqueue / drainBatch / ack cycles
const outbox = new DdilOutboxQueue({ maxEntries: 64 });
const hlc = new HybridLogicalClock("fuzz-node");
for (let i = 0; i < iterations; i++) {
  const id = `m-${rng.nextInt(128)}`;
  const size = 1 + rng.nextInt(512);
  outbox.enqueue({
    id,
    priority: rng.nextInt(10),
    byteSize: size,
    ttlMs: 60_000,
    hlc: hlc.tick(),
    payload: new Uint8Array(4)
  });
  assert.ok(outbox.size() <= 64);

  if (i % 5 === 0) {
    const budget = rng.nextInt(1024);
    const batch = outbox.drainBatch(budget);
    outbox.ack(batch.map((b) => b.id));
  }
}

const elapsedMs = Number((performance.now() - t0).toFixed(2));
console.log(
  `Fuzzing Suite: 4 targets x ${iterations} iterations passed (seed=0x${seed.toString(16)}, durationMs=${elapsedMs})`
);
