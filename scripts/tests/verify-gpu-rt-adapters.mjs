// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { VulkanRayTracingAdapter } from "../../packages/adapters/gpu-vulkan/dist/index.js";
import { MetalRayTracingAdapter } from "../../packages/adapters/gpu-metal/dist/index.js";
import { CudaOptixRayTracingAdapter } from "../../packages/adapters/gpu-cuda/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "rt-1" };
const blas = { blasId: "b1", geometryDigestHex: "abcd", triangleCount: 1000, vertexStrideBytes: 32, opaque: true, allowUpdate: false, preference: "FAST_TRACE", strategy: "SAH" };
const tlas = { tlasId: "t1", strategy: "SAH", instances: [{ instanceId: 1, blasId: "b1", transform3x4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], visibilityMask: 255, sbtOffset: 0 }] };
const cfg = { maxBounces: 4, samplesPerPixel: 8, inlineRayQuery: true, enableDenoising: true };

// 1. Vulkan
{
  const unconfigured = new VulkanRayTracingAdapter();
  assert.equal((await unconfigured.buildBlas(blas, ctx)).error?.code, "GPU_RT_UNSUPPORTED");

  const vk = new VulkanRayTracingAdapter({
    getCapabilities: () => ({ accelerationStructure: true, rayTracingPipeline: true, rayQuery: true }),
    queryMemory: async () => ({ resultBytes: 1024, buildScratchBytes: 256, updateScratchBytes: 128 }),
    buildBlas: async () => "vk-blas-1",
    buildTlas: async () => "vk-tlas-1",
    refit: async () => {},
    compact: async () => 512,
    createPipeline: async () => "vk-pipe-1",
    buildSbt: async () => "vk-sbt-1",
    traceRays: async () => {},
    denoise: async (f) => `${f}:vk-denoised`
  });
  assert.equal((await vk.buildBlas(blas, ctx)).value, "vk-blas-1");
  assert.equal((await vk.buildTlas(tlas, ctx)).value, "vk-tlas-1");
  assert.equal((await vk.createPipeline(cfg, ctx)).value, "vk-pipe-1");
  assert.equal((await vk.buildShaderBindingTable("vk-pipe-1", ctx)).value, "vk-sbt-1");
  assert.equal((await vk.traceRays("vk-pipe-1", "vk-sbt-1", "vk-tlas-1", ctx)).ok, true);
  assert.equal((await vk.denoiseFrame("hdr-0", ctx)).value, "hdr-0:vk-denoised");
}

// 2. Metal (with thermal throttling clamp)
{
  let seenCfg = null;
  const mtl = new MetalRayTracingAdapter({
    getCapabilities: () => ({ supportsRaytracing: true, unifiedMemory: true, isThermalThrottled: true }),
    queryMemory: async () => ({ resultBytes: 512, buildScratchBytes: 128, updateScratchBytes: 64 }),
    buildPrimitiveAs: async () => "mtl-prim-1",
    buildInstanceAs: async () => "mtl-inst-1",
    refit: async () => {},
    compact: async () => 256,
    createIntersectorPipeline: async (c) => { seenCfg = c; return "mtl-pipe-1"; },
    buildIntersectionTable: async () => "mtl-tbl-1",
    dispatchIntersector: async () => {},
    denoise: async (f) => `${f}:mtl-denoised`
  });
  assert.equal((await mtl.buildBlas(blas, ctx)).value, "mtl-prim-1");
  assert.equal((await mtl.createPipeline(cfg, ctx)).value, "mtl-pipe-1");
  assert.equal(seenCfg.maxBounces, 1);
  assert.equal(seenCfg.samplesPerPixel, 1);
  assert.equal((await mtl.denoiseFrame("hdr-0", ctx)).value, "hdr-0:mtl-denoised");
}

// 3. CUDA / OptiX
{
  const unavailable = new CudaOptixRayTracingAdapter({ isOptixAvailable: () => false });
  assert.equal((await unavailable.buildBlas(blas, ctx)).error?.code, "GPU_RT_UNSUPPORTED");

  const cuda = new CudaOptixRayTracingAdapter({
    isOptixAvailable: () => true,
    queryMemory: async () => ({ resultBytes: 2048, buildScratchBytes: 512, updateScratchBytes: 256 }),
    buildGas: async () => "optix-gas-1",
    buildIas: async () => "optix-ias-1",
    refit: async () => {},
    compact: async () => 1024,
    createOptixPipeline: async () => "optix-pipe-1",
    buildSbt: async () => "optix-sbt-1",
    optixLaunch: async () => {},
    optixDenoise: async (f) => `${f}:optix-denoised`
  });
  assert.equal((await cuda.buildBlas(blas, ctx)).value, "optix-gas-1");
  assert.equal((await cuda.buildTlas(tlas, ctx)).value, "optix-ias-1");
  assert.equal((await cuda.denoiseFrame("hdr-0", ctx)).value, "hdr-0:optix-denoised");
}

console.log("PASS: gpu RT L2 adapters (vulkan/metal/cuda 3/3 groups)");
