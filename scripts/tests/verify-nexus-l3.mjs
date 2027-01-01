// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { VramBudgetManager } from "../../packages/level-1/core-gpu/dist/index.js";
import { VulkanRayTracingAdapter } from "../../packages/adapters/gpu-vulkan/dist/index.js";
import { MetalRayTracingAdapter } from "../../packages/adapters/gpu-metal/dist/index.js";
import { NexusGpuOrchestrator } from "../../packages/level-3/nexus-gpu-orchestrator/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "l3-gpu-1" };
const clock = new FixedClock(9_000_000);
const hlc = new BoundedHlcClock("nexus-l3", clock);
const vram = new VramBudgetManager(100_000_000, 10_000_000, clock);

const vkFallback = new VulkanRayTracingAdapter(); // unconfigured -> fails over
const metalOk = new MetalRayTracingAdapter({
  getCapabilities: () => ({ supportsRaytracing: true, unifiedMemory: true, isThermalThrottled: false }),
  queryMemory: async () => ({ resultBytes: 512, buildScratchBytes: 128, updateScratchBytes: 64 }),
  buildPrimitiveAs: async () => "prim-1",
  buildInstanceAs: async () => "inst-1",
  refit: async () => {},
  compact: async () => 256,
  createIntersectorPipeline: async () => "pipe-1",
  buildIntersectionTable: async () => "tbl-1",
  dispatchIntersector: async () => {},
  denoise: async (f) => `${f}:denoised`
});

const orchestrator = new NexusGpuOrchestrator(
  vram,
  [
    { backendId: "vulkan", accel: vkFallback, pipeline: vkFallback, denoiser: vkFallback },
    { backendId: "metal", accel: metalOk, pipeline: metalOk, denoiser: metalOk }
  ],
  hlc
);

const outcome = await orchestrator.renderFrame(
  {
    frameId: "frame-001",
    tlas: { tlasId: "t1", strategy: "SAH", instances: [{ instanceId: 1, blasId: "b1", transform3x4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], visibilityMask: 255, sbtOffset: 0 }] },
    rtConfig: { maxBounces: 4, samplesPerPixel: 8, inlineRayQuery: true, enableDenoising: true },
    postProcess: { width: 640, height: 360, hdrBytesPerPixel: 8, toneMapping: "aces_filmic", enabledPasses: ["bloom", "tone_mapping"], maxTransientTargets: 2 },
    thermalState: "throttled"
  },
  ctx
);

assert.equal(outcome.ok, true);
assert.equal(outcome.value.backendUsed, "metal"); // fell back from unconfigured vulkan
assert.equal(outcome.value.effectiveRtConfig.maxBounces, 1); // clamped by serious thermal state
assert.equal(outcome.value.effectiveRtConfig.samplesPerPixel, 1);
assert.equal(outcome.value.denoisedFrameHandle, "frame-001:denoised");
assert.equal(vram.allocatedBytes, 0); // VRAM lease released deterministically

console.log("PASS: nexus-gpu-orchestrator L3 composition (failover + thermal clamp + VRAM lease)");
