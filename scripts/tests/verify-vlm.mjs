// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  VlmEngine,
  applyNms,
  computeIoU,
  fromPixelBBox,
  toPixelBBox,
  validateNormalizedBBox
} from "../../packages/level-1/core-vlm/dist/index.js";

const ctx = { tenantId: "tenant-vlm", correlationId: "corr-vlm-01" };

// 1. BBox validation, pixel conversion, IoU & NMS tie-breaking
{
  const norm = fromPixelBBox({ xMin: 100, yMin: 50, xMax: 300, yMax: 150, imageWidth: 400, imageHeight: 200 });
  assert.equal(norm.ok, true);
  assert.deepEqual(toPixelBBox(norm.value, 400, 200), {
    xMin: 100, yMin: 50, xMax: 300, yMax: 150, imageWidth: 400, imageHeight: 200
  });
  const bad = validateNormalizedBBox({ xMin: 0.8, yMin: 0.1, xMax: 0.2, yMax: 0.5 });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "VLM_INVALID_BBOX");

  assert.equal(computeIoU({ xMin: 0, yMin: 0, xMax: 1, yMax: 1 }, { xMin: 0, yMin: 0, xMax: 1, yMax: 1 }), 1);
  assert.equal(computeIoU({ xMin: 0, yMin: 0, xMax: 0.4, yMax: 0.4 }, { xMin: 0.6, yMin: 0.6, xMax: 1, yMax: 1 }), 0);

  const kept = applyNms([
    { detectionId: "d2", imageId: "i1", label: "car", bbox: { xMin: 0.1, yMin: 0.1, xMax: 0.5, yMax: 0.5 }, confidence: 0.9 },
    { detectionId: "d1", imageId: "i1", label: "car", bbox: { xMin: 0.11, yMin: 0.11, xMax: 0.51, yMax: 0.51 }, confidence: 0.9 },
    { detectionId: "d3", imageId: "i1", label: "person", bbox: { xMin: 0.1, yMin: 0.1, xMax: 0.5, yMax: 0.5 }, confidence: 0.8 }
  ], 0.5);
  assert.deepEqual(kept.map((d) => d.detectionId), ["d1", "d3"]);
}

// 2. VlmEngine infer, budget, stream monotonicity & sensitive zeroize
{
  const desc = {
    schemaVersion: 1,
    modelId: "moondream2-int4",
    family: "moondream2",
    variant: "1.9b-int4",
    capabilities: ["vqa", "detect", "streaming"],
    maxImagesPerPrompt: 2,
    maxImageWidth: 1024,
    maxImageHeight: 1024,
    maxPromptTokens: 2048,
    maxOutputTokens: 512,
    estimatedWeightsBytes: 1e9,
    estimatedScratchBytes: 200e6
  };
  let telemetryCount = 0;
  let streamSeqs = [0, 1];
  const baseTelemetry = {
    schemaVersion: 1,
    requestId: "r-1",
    modelId: desc.modelId,
    backend: "webgpu",
    capturedAtMs: 1000,
    memory: { modelWeightsBytes: 1e9, visionEncoderBytes: 100e6, kvCacheBytes: 50e6, scratchpadBytes: 50e6, peakRamBytes: 1.5e9 },
    latency: { preprocessMs: 5, visionEncodeMs: 20, ttftMs: 40, decodeMs: 60, totalMs: 100 },
    throughput: { promptTokens: 100, generatedTokens: 20, tokensPerSecond: 333 },
    thermalState: "nominal",
    degraded: false
  };

  const engine = new VlmEngine({
    backend: {
      descriptor: desc,
      backendKind: "webgpu",
      async initialize() { return ok(undefined); },
      async infer() {
        return ok({
          text: "un auto rojo",
          detections: [{ detectionId: "d1", imageId: "img1", label: "car", bbox: { xMin: 0.1, yMin: 0.2, xMax: 0.5, yMax: 0.6 }, confidence: 0.95 }],
          points: [],
          ocrBlocks: [],
          telemetry: baseTelemetry
        });
      },
      async *inferStream() {
        yield ok({ schemaVersion: 1, requestId: "r-1", seq: streamSeqs[0], emittedAtMs: 1000, event: { kind: "started", modelId: desc.modelId, task: "vqa", inputImageCount: 1 } });
        yield ok({ schemaVersion: 1, requestId: "r-1", seq: streamSeqs[1], emittedAtMs: 1010, event: { kind: "completed", stopReason: "eos", finalText: "ok", detections: [], points: [], ocrBlocks: [], telemetry: baseTelemetry } });
      },
      async reset() { return ok(undefined); },
      async dispose() {}
    },
    preprocess: {
      async prepare(img) { return ok(img); }
    },
    telemetry: { record() { telemetryCount += 1; } },
    budget: { maxRamBytes: 4e9, maxLatencyMs: 5000, maxConcurrentRequests: 2, maxThermalState: "serious" }
  });

  assert.equal((await engine.initialize(ctx)).ok, true);
  const sensitiveData = new Uint8Array([1, 2, 3, 4]);
  const prompt = {
    schemaVersion: 1,
    requestId: "r-1",
    task: "detect",
    images: [{ imageId: "img1", sensitive: true, source: { kind: "bytes", mimeType: "image/png", width: 640, height: 480, data: sensitiveData } }],
    parts: [{ type: "image", imageId: "img1" }, { type: "text", text: "detect cars" }],
    createdAtMs: 1000
  };
  const res = await engine.infer(prompt, ctx);
  assert.equal(res.ok, true);
  assert.equal(telemetryCount, 1);
  assert.deepEqual([...sensitiveData], [0, 0, 0, 0], "sensitive bytes must be zeroized");

  // Unsupported task rejected
  const badTask = await engine.infer({ ...prompt, task: "ocr" }, ctx);
  assert.equal(badTask.ok, false);
  assert.equal(badTask.error.code, "VLM_UNSUPPORTED_TASK");

  // Stream order violation caught
  streamSeqs = [0, 5];
  const events = [];
  for await (const ev of engine.inferStream({ ...prompt, task: "vqa" }, ctx)) {
    events.push(ev);
  }
  assert.equal(events.length, 2);
  assert.equal(events[1].ok, false);
  assert.equal(events[1].error.code, "VLM_STREAM_ORDER_VIOLATION");

  await engine.dispose();
  assert.equal(engine.getState(), "disposed");
}

console.log("PASS: core-vlm (2/2 verification groups)");
