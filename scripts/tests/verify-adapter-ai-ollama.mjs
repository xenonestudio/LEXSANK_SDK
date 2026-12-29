// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { OllamaModelAdapter } from "../../packages/adapters/ai-ollama/dist/index.js";

assert.throws(() => new OllamaModelAdapter({ baseUrl: "http://remote.example.test:11434" }), /https:\/\//);

const adapter = new OllamaModelAdapter({
  clock: new ManualClock(1000),
  fetchImpl: async () => ({
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({
        message: { content: "hello from ollama" },
        prompt_eval_count: 4,
        eval_count: 2
      });
    }
  })
});

const res = await adapter.generate(
  { modelId: "llama3.2", messages: [{ role: "user", content: "hi" }] },
  { tenantId: "t1", correlationId: "c1" }
);
assert.equal(res.ok && res.value.content === "hello from ollama", true);
assert.equal(res.value.usage.outputTokens, 2);
console.log("Adapter AI Ollama Suite: 1 passed, 0 failed");
