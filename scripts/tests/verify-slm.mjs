// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  SLM_MODEL_PROFILES,
  SlmEngine,
  createSlmError,
  negotiateSlmCapabilities,
  parseSlmPromptJson
} from "../../packages/level-1/core-slm/dist/index.js";

const ctx = { tenantId: "tenant-slm", correlationId: "corr-slm-01" };

// 1. Model profiles invariants
assert.equal(SLM_MODEL_PROFILES.qwen3.reasoningDelimiters?.startToken, "<think>");
assert.equal(SLM_MODEL_PROFILES.gemma3.reasoningMode, "none");
assert.equal(SLM_MODEL_PROFILES.smollm3.maxSupportedContextLength, 65_536);
assert.equal(SLM_MODEL_PROFILES.phi4_mini.defaultContextLength, 16_384);

// 2. Anti-prototype pollution
const polluted = parseSlmPromptJson('{"__proto__":{"x":1},"schemaVersion":1}');
assert.equal(polluted.ok, false);
assert.equal(polluted.error.code, "SLM_PROTOTYPE_POLLUTION_BLOCKED");

// 3. Capability negotiation
const caps = {
  streaming: true,
  reasoning: false,
  toolCalling: true,
  structuredJson: true,
  kvCacheReuse: true,
  adapterName: "mock-llamacpp",
  adapterVersion: "0.1.0",
  maxContextLength: 32_768
};
const strictCap = negotiateSlmCapabilities(
  { streaming: true, reasoning: true, toolCalling: false, structuredJson: false, kvCacheReuse: false },
  caps,
  { mode: "strict", required: {} }
);
assert.equal(strictCap.ok, false);
assert.equal(strictCap.error.code, "SLM_UNSUPPORTED_FEATURE");

// 4. SlmEngine full pipeline: integrity check -> context limit -> thermal abort -> reasoning/content stream
{
  const clock = new FixedClock(90_000);
  const hlcClock = new BoundedHlcClock("node-slm", clock);
  let thermalState = "nominal";
  let emittedSnapshots = 0;

  const engine = new SlmEngine({
    sessionId: "sess-slm-1",
    modelId: "qwen3-4b-q4",
    clock,
    hlcClock,
    loader: {
      async resolveArtifact(modelId) {
        return ok({ modelId, family: "qwen3", quantization: "q4_k_m", digestHex: "abcd", contextLength: 4096 });
      },
      async verifyIntegrity() { return ok(undefined); }
    },
    backend: {
      backendId: "mock-backend",
      capabilities: () => ({ ...caps, reasoning: true }),
      async load() { return ok(undefined); },
      async generateStream(_req, onEvent) {
        onEvent({ kind: "reasoning_boundary", phase: "start", delimiter: "<think>" });
        onEvent({ kind: "token_delta", channel: "reasoning", text: "step 1" });
        onEvent({ kind: "reasoning_boundary", phase: "end", delimiter: "</think>" });
        onEvent({ kind: "token_delta", channel: "content", text: "respuesta final" });
        onEvent({
          kind: "done",
          finishReason: "stop",
          usage: { promptTokens: 10, reasoningTokens: 4, contentTokens: 3, totalTokens: 17 },
          finalTelemetry: {
            schemaVersion: 1,
            capturedAtMs: clock.nowMs(),
            deviceClass: "gpu",
            modelFamily: "qwen3",
            modelId: "qwen3-4b-q4",
            usage: { promptTokens: 10, reasoningTokens: 4, contentTokens: 3, totalTokens: 17 },
            latency: { prefillMs: 12, timeToFirstTokenMs: 18, decodeMs: 50, totalElapsedMs: 68 },
            memory: { kvCacheUsedBytes: 1024 }
          }
        });
        return ok(undefined);
      },
      async reset() { return ok(undefined); },
      async dispose() {}
    },
    tokenizer: {
      async countTokens(msgs) { return ok(msgs.length * 10); },
      async applyChatTemplate() { return ok("formatted"); }
    },
    resourceMonitor: {
      async sampleMemory() { return ok({ hostRamUsedBytes: 512e6 }); },
      async sampleThermal() { return ok({ state: thermalState, throttled: thermalState === "critical" }); }
    },
    telemetry: {
      emitSnapshot() { emittedSnapshots += 1; },
      emitError() {}
    },
    resourceBudget: { abortOnThermalCritical: true, maxHostRamBytes: 4e9 }
  });

  assert.equal((await engine.init(ctx)).ok, true);
  assert.equal(engine.getState(), "ready");

  const req = {
    schemaVersion: 1,
    requestId: "req-1",
    createdAtMs: clock.nowMs(),
    messages: [{ role: "user", parts: [{ kind: "text", text: "hola" }] }],
    sampling: { maxOutputTokens: 128 }
  };
  const received = [];
  const genRes = await engine.generate(req, (e) => received.push(e), ctx);
  assert.equal(genRes.ok, true);
  assert.equal(received.length, 5);
  assert.deepEqual(received.map((e) => e.sequence), [0, 1, 2, 3, 4]);
  assert.equal(received[1].event.channel, "reasoning");
  assert.equal(received[3].event.channel, "content");
  assert.equal(emittedSnapshots, 1);

  // Critical thermal aborts fail-closed
  thermalState = "critical";
  const thermRes = await engine.generate(req, () => {}, ctx);
  assert.equal(thermRes.ok, false);
  assert.equal(thermRes.error.code, "SLM_THERMAL_THROTTLE_ABORT");

  // Integrity failure blocks init
  const badEngine = new SlmEngine({
    sessionId: "sess-bad",
    modelId: "bad-model",
    clock,
    loader: {
      async resolveArtifact(modelId) {
        return ok({ modelId, family: "qwen3", digestHex: "00", contextLength: 4096 });
      },
      async verifyIntegrity() {
        return err(createSlmError("SLM_MODEL_INTEGRITY_FAILED", "SHA-256 mismatch"));
      }
    },
    backend: {
      backendId: "mock-b",
      capabilities: () => caps,
      async load() { return ok(undefined); },
      async generateStream() { return ok(undefined); },
      async reset() { return ok(undefined); },
      async dispose() {}
    }
  });
  const badInit = await badEngine.init(ctx);
  assert.equal(badInit.ok, false);
  assert.equal(badInit.error.code, "SLM_MODEL_INTEGRITY_FAILED");

  await engine.dispose();
  assert.equal(engine.getState(), "closed");
}

console.log("PASS: core-slm (4/4 verification groups)");
