// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  BackendRegistry,
  DynamicBackendRouter,
  HealthTracker,
  ThermalGovernor,
  computeBackendScore,
  createRoutingError,
  planThermalMitigation
} from "../../packages/level-1/core-hw-router/dist/index.js";

const ctx = {
  tenantId: "tenant-test",
  correlationId: "corr-hw-001"
};

function makeAppleM2Backends() {
  return [
    {
      backendId: "m2-ane",
      kind: "apple_m2",
      subLane: "m2_ane",
      runtime: "coreml",
      supportedPrecisions: ["fp16", "int8"],
      supportedOps: ["matmul", "conv2d", "vad"],
      supportsDynamicShapes: false,
      memory: { dedicatedTotalBytes: 16e9, dedicatedFreeBytes: 10e9, unifiedPool: true, sharedPoolId: "m2-unified", bandwidthGBps: 100 },
      ratedTdpWatts: 4,
      relativeThroughput: 4.5,
      priorityHint: 90
    },
    {
      backendId: "m2-gpu",
      kind: "apple_m2",
      subLane: "m2_gpu",
      runtime: "metal",
      supportedPrecisions: ["fp32", "fp16", "int8"],
      supportedOps: ["matmul", "conv2d", "attention", "vad"],
      supportsDynamicShapes: true,
      memory: { dedicatedTotalBytes: 16e9, dedicatedFreeBytes: 10e9, unifiedPool: true, sharedPoolId: "m2-unified", bandwidthGBps: 100 },
      ratedTdpWatts: 12,
      relativeThroughput: 8.0,
      priorityHint: 80
    },
    {
      backendId: "m2-cpu",
      kind: "apple_m2",
      subLane: "m2_cpu",
      runtime: "accelerate",
      supportedPrecisions: ["fp32", "fp16", "int8"],
      supportedOps: ["matmul", "conv2d", "attention", "vad"],
      supportsDynamicShapes: true,
      memory: { dedicatedTotalBytes: 16e9, dedicatedFreeBytes: 10e9, unifiedPool: true, sharedPoolId: "m2-unified", bandwidthGBps: 100 },
      ratedTdpWatts: 15,
      relativeThroughput: 1.2,
      priorityHint: 10
    }
  ];
}

function makeHeterogeneousBackends() {
  return [
    {
      backendId: "dgpu-0",
      kind: "dgpu",
      runtime: "cuda",
      supportedPrecisions: ["fp32", "fp16", "bf16", "int8"],
      supportedOps: ["matmul", "conv2d", "attention"],
      supportsDynamicShapes: true,
      memory: { dedicatedTotalBytes: 16e9, dedicatedFreeBytes: 8e9, unifiedPool: false, bandwidthGBps: 320 },
      ratedTdpWatts: 180,
      relativeThroughput: 20,
      priorityHint: 100
    },
    {
      backendId: "igpu-0",
      kind: "igpu",
      runtime: "vulkan",
      supportedPrecisions: ["fp32", "fp16", "int8"],
      supportedOps: ["matmul", "conv2d", "attention"],
      supportsDynamicShapes: true,
      memory: { dedicatedTotalBytes: 8e9, dedicatedFreeBytes: 6e9, unifiedPool: true, sharedPoolId: "sys-ram", bandwidthGBps: 60 },
      ratedTdpWatts: 25,
      relativeThroughput: 5,
      priorityHint: 60
    },
    {
      backendId: "npu-0",
      kind: "npu",
      runtime: "nnapi",
      supportedPrecisions: ["int8", "int4"],
      supportedOps: ["matmul", "conv2d"],
      supportsDynamicShapes: false,
      memory: { dedicatedTotalBytes: 2e9, dedicatedFreeBytes: 2e9, unifiedPool: false, bandwidthGBps: 40 },
      ratedTdpWatts: 5,
      relativeThroughput: 6,
      priorityHint: 70
    },
    {
      backendId: "cpu-0",
      kind: "cpu",
      runtime: "onnx-cpu",
      supportedPrecisions: ["fp32", "fp16", "int8", "int4"],
      supportedOps: ["matmul", "conv2d", "attention"],
      supportsDynamicShapes: true,
      memory: { dedicatedTotalBytes: 32e9, dedicatedFreeBytes: 24e9, unifiedPool: false, bandwidthGBps: 50 },
      ratedTdpWatts: 45,
      relativeThroughput: 1,
      priorityHint: 10
    }
  ];
}

// 1. Apple M2 sharedPoolId deduplication
{
  const reg = new BackendRegistry(makeAppleM2Backends());
  assert.equal(reg.getTotalDeduplicatedFreeMemoryBytes(), 10e9, "sharedPoolId must not double-count");
  assert.equal(reg.reserveMemory("m2-gpu", 4e9), true);
  assert.equal(reg.getAvailableMemoryBytes("m2-ane"), 6e9, "reservation must propagate across shared pool");
  assert.equal(reg.getAvailableMemoryBytes("m2-cpu"), 6e9);
  reg.releaseMemory("m2-gpu", 4e9);
  assert.equal(reg.getAvailableMemoryBytes("m2-ane"), 10e9);
}

// 2. Cost model determinism & powerSensitivity
{
  const backends = makeHeterogeneousBackends();
  const vlmStrict = {
    workloadId: "asr-1",
    modality: "asr",
    requiredOps: ["matmul"],
    preferredPrecision: "int8",
    fallbackPrecisions: ["fp16"],
    estimatedMemoryBytes: 512e6,
    dynamicShapes: false,
    latencyBudgetMs: 50,
    powerSensitivity: "strict",
    allowDegradedPrecision: true,
    allowCpuFallback: true
  };
  const dgpu = backends[0];
  const npu = backends[2];
  const sDgpu = computeBackendScore({ backend: dgpu, workload: vlmStrict, availableMemoryBytes: 8e9, thermalState: "nominal", maxThroughput: 20 });
  const sNpu = computeBackendScore({ backend: npu, workload: vlmStrict, availableMemoryBytes: 2e9, thermalState: "nominal", maxThroughput: 20 });
  assert.ok(sNpu > sDgpu, `strict power sensitivity should favor NPU (${sNpu}) over dGPU (${sDgpu})`);
}

// 3. ThermalGovernor asymmetric hysteresis + minDwellMs + hardwareThrottling override
{
  const clock = new ManualClock(1_000);
  const gov = new ThermalGovernor(clock, { minDwellMs: 15_000 });
  assert.equal(gov.update("apple_m2", { backendId: "m2-gpu", timestampMs: 1_000, coreTempC: 70, skinTempC: 48, hardwareThrottling: false, utilizationPct: 80 }), "critical");
  assert.equal(gov.isLockedOut("m2-gpu"), true);
  // Cool down before minDwellMs -> stays critical (anti-flapping)
  clock.advanceBy(5_000);
  assert.equal(gov.update("apple_m2", { backendId: "m2-gpu", timestampMs: 6_000, coreTempC: 60, skinTempC: 40, hardwareThrottling: false, utilizationPct: 20 }), "critical");
  // Past minDwellMs and below hysteresis (48 - 3 = 45) -> steps down to throttled
  clock.advanceBy(15_000);
  assert.equal(gov.update("apple_m2", { backendId: "m2-gpu", timestampMs: 21_000, coreTempC: 60, skinTempC: 40, hardwareThrottling: false, utilizationPct: 20 }), "throttled");
  // hardwareThrottling override forces at least throttled even at low temp
  clock.advanceBy(20_000);
  assert.equal(gov.update("dgpu", { backendId: "dgpu-0", timestampMs: 41_000, coreTempC: 45, hardwareThrottling: true, utilizationPct: 10 }), "throttled");
}

// 4. Mitigation ladder
{
  const dgpu = makeHeterogeneousBackends()[0];
  const workload = {
    workloadId: "slm-1",
    modality: "slm",
    requiredOps: ["matmul"],
    preferredPrecision: "fp32",
    fallbackPrecisions: ["fp16", "int8"],
    estimatedMemoryBytes: 2e9,
    dynamicShapes: true,
    latencyBudgetMs: 200,
    powerSensitivity: "low",
    allowDegradedPrecision: true,
    allowCpuFallback: true
  };
  const elevated = planThermalMitigation(dgpu, workload, "fp32", "elevated", 4, 2);
  assert.equal(elevated.maxBatchSize, 2);
  assert.equal(elevated.maxConcurrency, 1);
  const throttled = planThermalMitigation(dgpu, workload, "fp32", "throttled", 4, 2);
  assert.equal(throttled.activePrecision, "fp16");
  const critical = planThermalMitigation(dgpu, workload, "fp32", "critical", 4, 2);
  assert.equal(critical.shouldMigrate, true);
}

// 5. HealthTracker circuit breaker backoff (3 failures -> open 15s -> half-open -> fail -> 60s)
{
  const clock = new ManualClock(10_000);
  const ht = new HealthTracker(clock);
  assert.equal(ht.recordHardFailure("dgpu-0"), "closed");
  assert.equal(ht.recordHardFailure("dgpu-0"), "closed");
  assert.equal(ht.recordHardFailure("dgpu-0"), "open");
  assert.equal(ht.canDispatch("dgpu-0", "w1"), false);
  clock.advanceBy(15_000);
  assert.equal(ht.getState("dgpu-0"), "half_open");
  ht.beginProbeIfHalfOpen("dgpu-0");
  assert.equal(ht.canDispatch("dgpu-0", "w1"), false, "only single half-open probe allowed");
  assert.equal(ht.recordHardFailure("dgpu-0"), "open");
  clock.advanceBy(30_000);
  assert.equal(ht.getState("dgpu-0"), "open", "second backoff stage must be 60s");
  clock.advanceBy(30_000);
  assert.equal(ht.getState("dgpu-0"), "half_open");
  ht.recordSuccess("dgpu-0");
  assert.equal(ht.getState("dgpu-0"), "closed");
}

// 6. Contract failover: dGPU OOM -> CPU / iGPU, NPU unsupported op -> bypass
{
  const clock = new ManualClock(100_000);
  const audits = [];
  const router = new DynamicBackendRouter({
    clock,
    backends: makeHeterogeneousBackends(),
    onAudit: (r) => audits.push(r)
  });

  const vlmWorkload = {
    workloadId: "vlm-1",
    modality: "vlm",
    requiredOps: ["matmul", "attention"],
    preferredPrecision: "fp16",
    fallbackPrecisions: ["int8"],
    estimatedMemoryBytes: 4e9,
    dynamicShapes: true,
    latencyBudgetMs: 300,
    powerSensitivity: "low",
    allowDegradedPrecision: true,
    allowCpuFallback: true
  };

  const calls = [];
  const res = await router.execute(
    vlmWorkload,
    { prompt: "describe" },
    {
      async execute(hint) {
        calls.push(hint.backendId);
        if (hint.backendId === "dgpu-0") {
          return err(createRoutingError("RT_MEMORY_EXHAUSTED", "VRAM OOM", { backendId: "dgpu-0" }));
        }
        return ok({ handledBy: hint.backendId });
      }
    },
    ctx
  );
  assert.equal(res.ok, true);
  assert.equal(calls[0], "dgpu-0");
  assert.notEqual(res.value.handledBy, "dgpu-0");
  assert.ok(audits.some((a) => a.reasonCode === "FAILOVER_OOM"));

  // Apple M2 skin critical migrates off m2-gpu to m2-ane/m2-cpu
  const m2Router = new DynamicBackendRouter({
    clock,
    backends: makeAppleM2Backends(),
    thermalSensor: {
      async readSnapshot(backendId) {
        if (backendId === "m2-gpu") {
          return ok({ backendId, timestampMs: clock.nowMs(), coreTempC: 72, skinTempC: 49, hardwareThrottling: false, utilizationPct: 95 });
        }
        return ok({ backendId, timestampMs: clock.nowMs(), coreTempC: 50, skinTempC: 34, hardwareThrottling: false, utilizationPct: 20 });
      }
    }
  });
  await m2Router.refreshThermalSnapshots(ctx);
  const m2Decision = m2Router.select({
    workloadId: "asr-m2",
    modality: "asr",
    requiredOps: ["matmul", "vad"],
    preferredPrecision: "fp16",
    fallbackPrecisions: ["int8"],
    estimatedMemoryBytes: 1e9,
    dynamicShapes: false,
    latencyBudgetMs: 100,
    powerSensitivity: "balanced",
    allowDegradedPrecision: true,
    allowCpuFallback: true
  });
  assert.equal(m2Decision.ok, true);
  assert.notEqual(m2Decision.value.selectedBackendId, "m2-gpu");

  // NPU unsupported op -> bypass without retry on next call
  const npuRouter = new DynamicBackendRouter({ clock, backends: makeHeterogeneousBackends() });
  const opWorkload = {
    workloadId: "op-static",
    modality: "asr",
    requiredOps: ["matmul"],
    preferredPrecision: "int8",
    fallbackPrecisions: ["fp16"],
    estimatedMemoryBytes: 256e6,
    dynamicShapes: false,
    latencyBudgetMs: 50,
    powerSensitivity: "strict",
    allowDegradedPrecision: true,
    allowCpuFallback: true
  };
  const firstCalls = [];
  const bypassRes = await npuRouter.execute(
    opWorkload,
    {},
    {
      async execute(hint) {
        firstCalls.push(hint.backendId);
        if (hint.backendId === "npu-0") {
          return err(createRoutingError("RT_UNSUPPORTED_OP", "Op not supported", { backendId: "npu-0" }));
        }
        return ok({ handledBy: hint.backendId });
      }
    },
    ctx
  );
  assert.equal(bypassRes.ok, true);
  assert.equal(firstCalls[0], "npu-0");
  assert.equal(npuRouter.health.isExcludedForWorkload("npu-0", "op-static"), true);

  // AbortSignal cancellation
  const ac = new AbortController();
  ac.abort();
  const aborted = await npuRouter.execute(opWorkload, {}, { async execute() { return ok(true); } }, { ...ctx, signal: ac.signal });
  assert.equal(aborted.ok, false);
  assert.equal(aborted.error.code, "RT_ABORTED");
}

console.log("PASS: core-hw-router (6/6 verification groups)");
