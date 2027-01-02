// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  GpuComputeScheduler,
  GpuError,
  VramBudgetManager,
  blendTemporalDenoise,
  estimatePostProcessingVramBytes,
  planRenderPasses,
  shouldRebuildBvh,
  validatePostProcessingConfig,
  validateTlasDescriptor
} from "../../packages/level-1/core-gpu/dist/index.js";

const vram = new VramBudgetManager(1024, 128, new FixedClock(1000));
assert.equal(vram.availableBytes, 896);
const r1 = vram.reserve(512, "tensor-a");
assert.equal(r1.ok, true);
assert.equal(vram.reserve(512, "tensor-b").error.code, "GPU_VRAM_EXHAUSTED");
r1.value.release();
r1.value.release();
assert.equal(vram.availableBytes, 896);

const ctx = { tenantId: "t1", correlationId: "c1" };
const sched = new GpuComputeScheduler({
  vram,
  gpu: {
    backend: "webgpu",
    async execute(task) {
      if (task.input === "fail-gpu") return err(new GpuError("GPU_DISPATCH_FAILED", "boom"));
      return ok(task.input + ":gpu");
    }
  },
  cpuFallback: {
    async executeOnCpu(task) {
      return ok(task.input + ":cpu");
    }
  }
});

const okGpu = await sched.dispatch({ taskId: "j1", requiredVramBytes: 256, input: "img" }, ctx);
assert.equal(okGpu.ok && okGpu.value.backendUsed === "webgpu" && okGpu.value.fellBackToCpu === false, true);

const fallbackErr = await sched.dispatch({ taskId: "j2", requiredVramBytes: 256, input: "fail-gpu" }, ctx);
assert.equal(fallbackErr.ok && fallbackErr.value.fellBackToCpu === true && fallbackErr.value.output === "fail-gpu:cpu", true);

const fallbackOom = await sched.dispatch({ taskId: "j3", requiredVramBytes: 4096, input: "huge" }, ctx);
assert.equal(fallbackOom.ok && fallbackOom.value.fellBackToCpu === true && fallbackOom.value.output === "huge:cpu", true);
assert.equal(vram.allocatedBytes, 0);

// RT / BVH & HDR post-processing contracts
assert.equal(shouldRebuildBvh(100, 120), false);
assert.equal(shouldRebuildBvh(100, 130), true);
assert.equal(
  validateTlasDescriptor({
    tlasId: "main-tlas",
    strategy: "SAH",
    instances: [{ instanceId: 1, blasId: "mesh-1", transform3x4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], visibilityMask: 0xff, sbtOffset: 0 }]
  }).ok,
  true
);
assert.equal(
  validateTlasDescriptor({
    tlasId: "bad-tlas",
    strategy: "HLBVH",
    instances: [{ instanceId: 1, blasId: "mesh-1", transform3x4: [1, 0, 0], visibilityMask: 0xff, sbtOffset: 0 }]
  }).error?.code,
  "GPU_BVH_BUILD_FAILED"
);
const pp = {
  width: 1920,
  height: 1080,
  hdrBytesPerPixel: 8,
  toneMapping: "aces_filmic",
  enabledPasses: ["auto_exposure", "bloom", "tone_mapping"],
  maxTransientTargets: 2
};
assert.equal(validatePostProcessingConfig(pp).ok, true);
assert.equal(estimatePostProcessingVramBytes(pp), 1920 * 1080 * 8 * 2);

// Render pass DAG scheduler & reference temporal denoiser
const plan = planRenderPasses([
  { passId: "tonemap", dependsOn: ["rt"], transientBytes: 512 },
  { passId: "rt", dependsOn: ["gbuffer"], transientBytes: 2048 },
  { passId: "gbuffer", dependsOn: [], transientBytes: 1024 }
]);
assert.equal(plan.ok, true);
assert.deepEqual(plan.value.orderedPassIds, ["gbuffer", "rt", "tonemap"]);
assert.equal(plan.value.peakTransientBytes, 2048);
assert.equal(planRenderPasses([{ passId: "a", dependsOn: ["b"], transientBytes: 1 }, { passId: "b", dependsOn: ["a"], transientBytes: 1 }]).error?.code, "GPU_DISPATCH_FAILED");

const denoised = blendTemporalDenoise(new Float32Array([10, 20]), new Float32Array([0, 0]), 0.75);
assert.equal(denoised.ok && denoised.value[0] === 2.5 && denoised.value[1] === 5, true);

console.log("Gpu Suite: 3 passed, 0 failed");
