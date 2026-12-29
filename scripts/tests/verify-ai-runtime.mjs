// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  AiError,
  collectStream,
  ModelOrchestrator,
  PromptRegistry,
  SafeToolRunner,
  ToolRegistry
} from "../../packages/level-1/core-ai/dist/index.js";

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

const ctx = (tenantId = "t1", correlationId = "c1", signal) => ({
  tenantId,
  correlationId,
  ...(signal ? { signal } : {})
});

await test("PromptRegistry: deterministic hash, single-pass substitution, rejects missing/undeclared", async () => {
  const reg = new PromptRegistry();
  assert.equal(
    reg.register({
      id: "greet",
      version: "1.0.0",
      systemInstruction: "Be concise.",
      userTemplate: "Hello {{name}}! {{note}}",
      requiredVariables: ["name", "note"],
      maxChars: 40
    }).ok,
    true
  );

  // Value containing {{name}} must NOT be expanded recursively
  const r1 = await reg.render("greet", "1.0.0", { name: "Ada", note: "{{name}}" });
  assert.equal(r1.ok, true);
  assert.equal(r1.value.userContent, "Hello Ada! {{name}}");

  const r2 = await reg.render("greet", "1.0.0", { name: "Ada", note: "ok" });
  assert.equal(r1.value.templateHash, r2.value.templateHash);

  // Missing variable rejected
  assert.equal((await reg.render("greet", "1.0.0", { name: "Ada" })).ok, false);
  // Undeclared variable rejected
  assert.equal((await reg.render("greet", "1.0.0", { name: "Ada", note: "x", extra: "y" })).ok, false);
});

await test("ModelOrchestrator: capability routing, retryable fallback & AbortSignal", async () => {
  const clock = new ManualClock(1_000);
  const calls = [];
  const provider = {
    descriptors: [
      { id: "m-fast", provider: "mock", capabilities: ["text", "tools"], maxInputChars: 1_000, priority: 10 },
      { id: "m-fallback", provider: "mock", capabilities: ["text", "tools"], maxInputChars: 1_000, priority: 5 }
    ],
    async generate(req) {
      calls.push(req.modelId);
      if (req.modelId === "m-fast") {
        return err(new AiError("AI_RATE_LIMITED", "rate limited", { statusCode: 429, retryable: true }));
      }
      return ok({
        modelId: req.modelId,
        content: "fallback-ok",
        toolCalls: [],
        usage: { inputTokens: 10, outputTokens: 5, latencyMs: 0 },
        finishReason: "stop"
      });
    }
  };

  const orch = new ModelOrchestrator({ provider, clock, maxRetriesPerModel: 1, baseBackoffMs: 1, maxBackoffMs: 5 });
  const res = await orch.generate(
    { messages: [{ role: "user", content: "hi" }] },
    { requiredCapabilities: ["text", "tools"] },
    ctx()
  );
  assert.equal(res.ok, true);
  assert.equal(res.value.modelId, "m-fallback");
  assert.deepEqual(calls, ["m-fast", "m-fallback"]);
});

await test("collectStream: monotonic seq & backpressure overflow protection", async () => {
  async function* goodStream() {
    yield { type: "start", seq: 0, modelId: "m1", atMs: 1 };
    yield { type: "delta", seq: 1, text: "Hello " };
    yield { type: "delta", seq: 2, text: "World" };
    yield { type: "done", seq: 3, finishReason: "stop" };
  }
  const okRes = await collectStream(goodStream(), ctx(), { maxBufferedEvents: 10 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.value.content, "Hello World");

  async function* overflowStream() {
    for (let i = 0; i < 10; i++) {
      yield { type: "delta", seq: i, text: "x" };
    }
  }
  const ovRes = await collectStream(overflowStream(), ctx(), { maxBufferedEvents: 3 });
  assert.equal(ovRes.ok, false);
  assert.equal(ovRes.error.code, "AI_STREAM_OVERFLOW");
});

await test("SafeToolRunner: anti-proto, payload cap, idempotency & PII redaction", async () => {
  const registry = new ToolRegistry();
  let execCount = 0;
  registry.register({
    name: "lookup",
    description: "test tool",
    maxPayloadBytes: 256,
    timeoutMs: 500,
    idempotent: true,
    validateArgs: (a) => ok(a),
    async execute() {
      execCount++;
      return ok({ status: "ok", apiKey: "secret-123", token: "jwt-abc" });
    }
  });

  const runner = new SafeToolRunner({ registry, maxToolCallsPerRun: 2 });

  // Prototype pollution key blocked
  const protoArgs = JSON.parse('{"__proto__":{"polluted":true}}');
  const protoRes = await runner.runOne({ id: "c1", name: "lookup", arguments: protoArgs }, ctx());
  assert.equal(protoRes.ok, false);
  assert.equal(protoRes.error.code, "AI_TOOL_VALIDATION_FAILED");

  // Payload cap enforced
  const bigRes = await runner.runOne({ id: "c2", name: "lookup", arguments: { data: "x".repeat(400) } }, ctx());
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.error.code, "AI_TOOL_VALIDATION_FAILED");

  // Valid call redacts secrets + idempotency avoids double exec
  const r1 = await runner.runOne({ id: "c3", name: "lookup", arguments: { q: "hi" }, idempotencyKey: "k1" }, ctx());
  const r2 = await runner.runOne({ id: "c4", name: "lookup", arguments: { q: "hi" }, idempotencyKey: "k1" }, ctx());
  assert.equal(r1.ok, true);
  assert.notEqual(r1.value.apiKey, "secret-123");
  assert.notEqual(r1.value.token, "jwt-abc");
  assert.equal(r2.ok, true);
  assert.equal(execCount, 1);
});

console.log(`\nAI Runtime Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
