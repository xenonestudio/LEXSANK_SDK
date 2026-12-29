// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { GeminiModelAdapter } from "../../packages/adapters/ai-gemini/dist/index.js";

assert.throws(() => new GeminiModelAdapter({ apiKey: "k", baseUrl: "http://insecure.example.test" }), /https:\/\//);

const clock = new ManualClock(1000);
let seenUrl = "";
let seenKeyHeader = "";
const adapter = new GeminiModelAdapter({
  apiKey: "fake-key-for-test",
  clock,
  fetchImpl: async (url, init) => {
    seenUrl = url;
    seenKeyHeader = init.headers["x-goog-api-key"];
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          candidates: [{ content: { parts: [{ text: "hello from gemini" }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 }
        });
      }
    };
  }
});

const res = await adapter.generate(
  { modelId: "gemini-2.5-flash", messages: [{ role: "user", content: "hi" }] },
  { tenantId: "t1", correlationId: "c1" }
);
assert.equal(res.ok && res.value.content === "hello from gemini", true);
assert.equal(res.value.usage.inputTokens, 5);
assert.equal(seenUrl.includes("fake-key-for-test"), false);
assert.equal(seenKeyHeader, "fake-key-for-test");
console.log("Adapter AI Gemini Suite: 1 passed, 0 failed");
