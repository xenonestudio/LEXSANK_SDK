// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { digestHex } from "../../packages/level-0/core-crypto/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  LocalVlmAdapter,
  LocalVlmModelLoader,
  normalizeBBox,
  parseFlorence2LocBBox
} from "../../packages/adapters/local-vlm/dist/index.js";

const ctx = { tenantId: "tenant-vlm", correlationId: "corr-local-vlm-01" };

// 1. Florence-2 <loc_N> parser & letterbox inversion
{
  const f2 = parseFlorence2LocBBox("<loc_0><loc_250><loc_999><loc_750>");
  assert.equal(f2.ok, true);
  assert.equal(f2.value.xMin, 0);
  assert.equal(f2.value.xMax, 1);

  const unpadded = normalizeBBox({ xMin: 0.2, yMin: 0.1, xMax: 0.8, yMax: 0.9 }, [0.1, 0.2, 0.1, 0.2]);
  assert.equal(unpadded.ok, true);
  assert.equal(Math.round(unpadded.value.xMin * 100), 0);
  assert.equal(Math.round(unpadded.value.xMax * 100), 100);
}

// 2. LocalVlmModelLoader SHA-256 verification + zeroize on mismatch
{
  const good = new Uint8Array([9, 8, 7, 6]);
  const expected = await digestHex("SHA-256", good);
  const loader = new LocalVlmModelLoader(async () => ok(good));
  assert.equal((await loader.verifyAndLoad("florence2-base", expected, ctx)).ok, true);

  const bad = new Uint8Array([9, 8, 7, 0]);
  const badLoader = new LocalVlmModelLoader(async () => ok(bad));
  const fail = await badLoader.verifyAndLoad("florence2-base", expected, ctx);
  assert.equal(fail.ok, false);
  assert.equal(fail.error.code, "VLM_INTEGRITY_MISMATCH");
  assert.deepEqual([...bad], [0, 0, 0, 0], "mismatched VLM shard must be zeroized");
}

// 3. LocalVlmAdapter lifecycle
{
  const adapter = new LocalVlmAdapter({
    descriptor: {
      schemaVersion: 1,
      modelId: "smolvlm2-500m",
      family: "smolvlm2",
      variant: "500m",
      capabilities: ["vqa"],
      maxImagesPerPrompt: 1,
      maxImageWidth: 512,
      maxImageHeight: 512,
      maxPromptTokens: 1024,
      maxOutputTokens: 256,
      estimatedWeightsBytes: 500e6,
      estimatedScratchBytes: 100e6
    },
    backendKind: "webgpu",
    runtime: {
      async initialize() { return ok(undefined); },
      async infer() {
        return ok({
          text: "ok",
          detections: [],
          points: [],
          ocrBlocks: [],
          telemetry: {
            schemaVersion: 1, requestId: "r1", modelId: "smolvlm2-500m", backend: "webgpu", capturedAtMs: 0,
            memory: { modelWeightsBytes: 500e6, visionEncoderBytes: 50e6, kvCacheBytes: 10e6, scratchpadBytes: 10e6, peakRamBytes: 600e6 },
            latency: { preprocessMs: 1, visionEncodeMs: 2, ttftMs: 3, decodeMs: 4, totalMs: 7 },
            throughput: { promptTokens: 10, generatedTokens: 2, tokensPerSecond: 500 },
            thermalState: "nominal", degraded: false
          }
        });
      },
      async *inferStream() {},
      async reset() { return ok(undefined); },
      async dispose() {}
    }
  });
  assert.equal((await adapter.initialize(ctx)).ok, true);
  const res = await adapter.infer({
    schemaVersion: 1, requestId: "r1", task: "vqa",
    images: [{ imageId: "i1", source: { kind: "handle", handleId: "h1", mimeType: "image/png", width: 256, height: 256, byteLength: 100 } }],
    parts: [{ type: "image", imageId: "i1" }], createdAtMs: 0
  }, ctx);
  assert.equal(res.ok, true);
  await adapter.dispose();
}

console.log("PASS: adapter-local-vlm (3/3 verification groups)");
