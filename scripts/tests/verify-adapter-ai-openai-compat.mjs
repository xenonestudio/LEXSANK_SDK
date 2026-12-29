// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { OpenAiCompatModelAdapter } from "../../packages/adapters/ai-openai-compat/dist/index.js";

assert.throws(() => new OpenAiCompatModelAdapter({ baseUrl: "http://remote.example.test" }), /https:\/\//);

const adapter = new OpenAiCompatModelAdapter({
  baseUrl: "https://api.example.test",
  apiKey: "fake-key",
  clock: new ManualClock(1000),
  fetchImpl: async () => ({
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({
        choices: [{ message: { content: "hello compat" } }],
        usage: { prompt_tokens: 7, completion_tokens: 3 }
      });
    }
  })
});

const res = await adapter.generate(
  { modelId: "gpt-compat", messages: [{ role: "user", content: "hi" }] },
  { tenantId: "t1", correlationId: "c1" }
);
assert.equal(res.ok && res.value.content === "hello compat" && res.value.usage.inputTokens === 7, true);
console.log("Adapter AI OpenAI-Compat Suite: 1 passed, 0 failed");
