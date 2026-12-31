// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  MCP_SCHEMA_VERSION,
  McpEngine,
  buildContextEnvelope,
  validateJsonAgainstSchema
} from "../../packages/level-1/core-mcp/dist/index.js";

const ctx = { tenantId: "tenant-mcp", correlationId: "corr-mcp-01" };

// 1. JSON Schema validation + anti-prototype pollution
{
  const schema = {
    type: "object",
    required: ["query"],
    additionalProperties: false,
    properties: {
      query: { type: "string", maxLength: 50 },
      limit: { type: "integer", minimum: 1, maximum: 20 }
    }
  };
  assert.equal(validateJsonAgainstSchema({ query: "lexsank", limit: 5 }, schema).ok, true);
  assert.equal(validateJsonAgainstSchema({ query: "x", extra: 1 }, schema).ok, false);
  const polluted = JSON.parse('{"query":"x","__proto__":{"p":1}}');
  assert.equal(validateJsonAgainstSchema(polluted, schema).error?.code, "MCP_SECURITY_VIOLATION");
}

// 2. Context envelope priority & redaction
{
  const env = buildContextEnvelope([
    { id: "c1", sourceUri: "lexsank://a", mimeType: "text/plain", content: "low priority", priority: 1, estimatedChars: 12, redacted: false },
    { id: "c2", sourceUri: "lexsank://b", mimeType: "text/plain", content: "high priority", priority: 10, estimatedChars: 13, redacted: false }
  ], { maxChunks: 1, maxTotalChars: 50, truncateOverflow: true }, 1000);
  assert.equal(env.ok, true);
  assert.equal(env.value.chunks[0].id, "c2");
  assert.equal(env.value.droppedCount, 1);
}

// 3. McpEngine tool call, resource read & prompt render
{
  const engine = new McpEngine({
    clock: new FixedClock(5000),
    toolInvoker: {
      async invoke(req) {
        return ok({ schemaVersion: MCP_SCHEMA_VERSION, callId: req.callId, toolName: req.toolName, isError: false, content: [{ type: "text", text: "done" }], durationMs: 2, timestampMs: 5000 });
      }
    },
    resourceReader: {
      async read(uri) {
        return ok({ schemaVersion: MCP_SCHEMA_VERSION, uri, mimeType: "text/plain", text: "spec content", timestampMs: 5000 });
      }
    }
  });
  assert.equal(engine.tools.register({
    schemaVersion: MCP_SCHEMA_VERSION,
    name: "sdk.search",
    description: "Search docs",
    inputSchema: { type: "object", required: ["q"], properties: { q: { type: "string" } } }
  }).ok, true);
  assert.equal((await engine.callTool({ schemaVersion: MCP_SCHEMA_VERSION, callId: "1", toolName: "sdk.search", arguments: { q: "asr" }, timestampMs: 5000 }, ctx)).ok, true);
  assert.equal((await engine.callTool({ schemaVersion: MCP_SCHEMA_VERSION, callId: "2", toolName: "sdk.search", arguments: {}, timestampMs: 5000 }, ctx)).error?.code, "MCP_VALIDATION_FAILED");

  engine.resources.register({ schemaVersion: MCP_SCHEMA_VERSION, uri: "lexsank://spec/1", name: "spec" });
  assert.equal((await engine.readResource("lexsank://spec/1", ctx)).value?.text, "spec content");

  engine.prompts.register({
    schemaVersion: MCP_SCHEMA_VERSION,
    name: "summarize",
    arguments: [{ name: "topic", required: true }],
    messages: [{ role: "user", content: "Resume {{topic}}" }]
  });
  assert.equal(engine.renderPrompt("summarize", { topic: "MCP" }).value?.messages[0].content, "Resume MCP");
}

console.log("PASS: core-mcp (3/3 verification groups)");
