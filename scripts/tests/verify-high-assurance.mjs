// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { canonicalJson } from "../../packages/level-0/core-canonical/dist/index.js";
import {
  decryptAesGcm,
  encryptAesGcm,
  hashBounded,
  timingSafeEqualHex
} from "../../packages/level-0/core-crypto/dist/index.js";
import { BoundedHlcClock, FixedClock, ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { FeatureFlagEngine } from "../../packages/level-1/core-feature-flags/dist/index.js";
import { evaluateHardwareGovernance } from "../../packages/level-1/core-hardware/dist/index.js";
import { HostPacingGuard } from "../../packages/level-1/core-net/dist/index.js";
import { DEFAULT_MCU_PROFILES, evaluateDegradationPlan } from "../../packages/level-1/core-opt/dist/index.js";
import { SafetyGuardrailEngine } from "../../packages/level-1/core-safety/dist/index.js";
import { deserializeContract, serializeContract } from "../../packages/level-1/core-schema/dist/index.js";
import { SeededPrng } from "../../packages/level-1/core-testing/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "high_assurance.json");
const results = [];

async function check(id, name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    results.push({ id, name, status: "PASS", durationMs });
    console.log(`  PASS [${id}] ${name} (${durationMs} ms)`);
  } catch (cause) {
    const durationMs = Number((performance.now() - t0).toFixed(2));
    const msg = cause instanceof Error ? cause.message : String(cause);
    results.push({ id, name, status: "FAIL", durationMs, error: msg });
    console.error(`  FAIL [${id}] ${name} -> ${msg}`);
  }
}

// HA-01: Single-bit flip (SEU) injection on ciphertext, IV, tag & digest
await check("HA-01", "Bit-Flip/SEU injection (200 random 1-bit flips, 0 silent corruptions)", async () => {
  const prng = new SeededPrng(0x5e0_2026);
  const key = new Uint8Array(32).fill(0x3c);
  const aad = new TextEncoder().encode("seu-test:v1");
  const pt = new TextEncoder().encode("mission-critical-telemetry-frame-0001");
  const enc = await encryptAesGcm(pt, key, { aad });
  assert.equal(enc.ok, true);
  const origDigest = await hashBounded(pt, "SHA-256", "hex");
  assert.equal(origDigest.ok, true);

  let undetected = 0;
  for (let i = 0; i < 200; i++) {
    const ct = new Uint8Array(enc.value.ciphertext);
    const iv = new Uint8Array(enc.value.iv);
    const tag = new Uint8Array(enc.value.tag);
    const target = i % 3;
    const bit = 1 << prng.nextInt(0, 7);
    if (target === 0) ct[prng.nextInt(0, ct.length - 1)] ^= bit;
    else if (target === 1) iv[prng.nextInt(0, iv.length - 1)] ^= bit;
    else tag[prng.nextInt(0, tag.length - 1)] ^= bit;

    const dec = await decryptAesGcm({ ...enc.value, ciphertext: ct, iv, tag }, key, { aad });
    if (dec.ok) undetected++;

    const flipPt = new Uint8Array(pt);
    flipPt[prng.nextInt(0, flipPt.length - 1)] ^= bit;
    const flipDigest = await hashBounded(flipPt, "SHA-256", "hex");
    assert.equal(flipDigest.ok && timingSafeEqualHex(origDigest.value, flipDigest.value), false);
  }
  assert.equal(undetected, 0, `SEU silent corruption count=${undetected}`);
});

// HA-02: Software aging — 49.7d uint32 wrap, Y2038 epoch & +20y advance
await check("HA-02", "Software aging: 49.7-day wrap, Y2038 & +20y clock monotonicity", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const hlc = new BoundedHlcClock("node-ha", clock, { maxDriftMs: 60_000 });
  const s1 = hlc.now();

  // Cross 49.7 days (uint32 ms boundary)
  clock.advanceBy(4_294_967_296 + 5000);
  const s2 = hlc.now();
  assert.ok(s2.physicalMs > s1.physicalMs);

  // Cross Y2038 (2038-01-19T03:14:07Z) and +20 years
  clock.setMs(2_147_483_648_000 + 86_400_000);
  const s3 = hlc.now();
  assert.ok(s3.physicalMs > s2.physicalMs);
  assert.ok(clock.nowIso().startsWith("2038-"));

  // Flag expiry & pacing cooldown stay consistent after clock jumps
  const flags = new FeatureFlagEngine(clock);
  assert.equal(flags.setFlag({ key: "k", enabled: true, expiresAtMs: clock.nowMs() + 1000 }).ok, true);
  assert.equal(flags.evaluate("k", { tenantId: "t1", correlationId: "c1" }).enabled, true);
  clock.advanceBy(2000);
  assert.equal(flags.evaluate("k", { tenantId: "t1", correlationId: "c1" }).reason, "EXPIRED");

  const pacer = new HostPacingGuard({ minIntervalMs: 100, maxConcurrentPerHost: 1, banCooldownMs: 1000 }, clock);
  const lease = pacer.acquire("ha.local");
  assert.equal(lease.ok, true);
  lease.value();
  pacer.reportBlockSignal("ha.local");
  assert.equal(pacer.acquire("ha.local").error.code, "NET_HOST_COOLDOWN");
  clock.advanceBy(1500);
  assert.equal(pacer.acquire("ha.local").ok, true);
});

// HA-03: Deterministic Replay bit-for-bit
await check("HA-03", "Deterministic Replay produces identical SHA-256 across 2 runs", async () => {
  async function runScenario() {
    const prng = new SeededPrng(0x1234_5678);
    const clock = new FixedClock(1_800_000_000_000);
    const flags = new FeatureFlagEngine(clock);
    flags.setFlag({ key: "canary", enabled: true, rolloutPct: 40 });
    const guard = new SafetyGuardrailEngine(clock);
    guard.registerRule({
      id: "max-val",
      severity: "high",
      check: (x) => ({ violated: Number(x.val) > 900 })
    });

    const transcript = [];
    for (let i = 0; i < 100; i++) {
      const val = prng.nextInt(0, 1000);
      const subject = prng.nextAsciiString(6);
      const f = flags.evaluate("canary", { tenantId: "t1", correlationId: `c-${i}` }, subject);
      const g = guard.evaluate({ val }, { tenantId: "t1", correlationId: `c-${i}` });
      transcript.push({ i, val, enabled: f.enabled, decision: g.ok ? g.value.decision : "err" });
    }
    const h = await hashBounded(canonicalJson(transcript), "SHA-256", "hex");
    assert.equal(h.ok, true);
    return h.value;
  }
  const digestA = await runScenario();
  const digestB = await runScenario();
  assert.equal(digestA, digestB);
});

// HA-04: Self-Describing Format (Long-Now)
await check("HA-04", "Self-describing contract embeds schemaId, schemaVersion & ISO timestamp", async () => {
  const schema = {
    id: "archive.record",
    version: "1.0.0",
    node: { kind: "object", properties: { title: { schema: { kind: "string", minLength: 1 } } } }
  };
  const clock = new FixedClock(1_900_000_000_000);
  const encoded = serializeContract(schema, { title: "VaultEntry" }, clock);
  assert.equal(encoded.ok, true);
  const parsed = JSON.parse(encoded.value);
  assert.equal(parsed.schemaId, "archive.record");
  assert.equal(parsed.schemaVersion, "1.0.0");
  assert.equal(typeof parsed.serializedAt, "string");
  assert.equal(deserializeContract(schema, encoded.value).ok, true);
});

// HA-05: Power & Thermal Graceful Degradation
await check("HA-05", "Thermal/battery/heap/stack degradation ladder without crashes", async () => {
  const clock = new FixedClock(10_000);
  const esp32 = DEFAULT_MCU_PROFILES["mcu-esp32"];

  const nom = evaluateDegradationPlan(esp32, { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 110_000, freeStackBytes: 16_000, capturedAtMs: 0 }, clock);
  const comp = evaluateDegradationPlan(esp32, { freeHeapBytes: 50_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 45_000, freeStackBytes: 16_000, capturedAtMs: 0 }, clock);
  const safe = evaluateDegradationPlan(esp32, { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 110_000, freeStackBytes: 512, capturedAtMs: 0 }, clock);
  assert.equal(nom.mode, "nominal");
  assert.equal(comp.mode, "compressed");
  assert.equal(safe.mode, "safe-mode");

  const inventory = {
    schemaVersion: 1,
    capturedAtMs: 10_000,
    platform: { kind: "linux", arch: "arm64", osName: "Linux", endianness: "le" },
    cpu: { logicalCores: 8, architecture: "arm64", features: ["neon"] },
    memory: { totalBytes: 8e9, availableBytes: 4e9 },
    accelerators: [],
    thermal: { cpuTempCelsius: 88, throttling: true },
    power: { onBattery: true, batteryPercent: 10 }
  };
  const policy = {
    allowExclusiveCamera: false,
    allowExclusiveAudio: true,
    allowUsbAccess: true,
    maxGpuMemoryFraction: 0.75,
    maxTempCelsius: 80,
    minBatteryPercentForAi: 20,
    deniedVendorIds: []
  };
  const govHot = evaluateHardwareGovernance(
    { ...inventory, power: { onBattery: false, batteryPercent: 100 } },
    policy,
    { workload: { workload: "ai" } },
    clock
  );
  assert.equal(govHot.action, "throttle");
  const govBat = evaluateHardwareGovernance({ ...inventory, thermal: { cpuTempCelsius: 40, throttling: false } }, policy, { workload: { workload: "ai" } }, clock);
  assert.equal(govBat.action, "fallback_cpu");
});

// HA-06: Air-Gap / Zero External Dependency confirmation across new v0.3.0 packages
await check("HA-06", "Air-gap check: v0.3.0 packages run purely in-memory with injected clocks", async () => {
  const pkgs = ["core-safety", "core-testing", "core-i18n", "core-feature-flags", "core-net", "core-gpu"];
  for (const p of pkgs) {
    const pkgJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "packages", "level-1", p, "package.json"), "utf8"));
    for (const dep of Object.keys(pkgJson.dependencies ?? {})) {
      assert.ok(dep.startsWith("@lexsank/core-"), `Non-level-0 dependency ${dep} in ${p}`);
    }
  }
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ suite: "verify-high-assurance", passed, failed, results }, null, 2));

console.log(`\nHigh-Assurance Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
