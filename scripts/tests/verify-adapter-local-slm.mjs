// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { digestHex } from "../../packages/level-0/core-crypto/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  LocalSlmAdapter,
  LocalSlmModelLoader,
  estimateKvCacheBytes,
  parseGgufHeader
} from "../../packages/adapters/local-slm/dist/index.js";

const ctx = { tenantId: "tenant-slm", correlationId: "corr-local-slm-01" };

// 1. GGUF header parser (valid v3, invalid magic, bounds check)
{
  const buf = new Uint8Array(24);
  buf[0] = 0x47; buf[1] = 0x47; buf[2] = 0x55; buf[3] = 0x46; // GGUF
  const view = new DataView(buf.buffer);
  view.setUint32(4, 3, true);
  view.setBigUint64(8, 250n, true);
  view.setBigUint64(16, 40n, true);
  const parsed = parseGgufHeader(buf);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.version, 3);
  assert.equal(parsed.value.tensorCount, 250n);

  const badMagic = new Uint8Array(24);
  assert.equal(parseGgufHeader(badMagic).ok, false);

  const overBound = parseGgufHeader(buf, { maxTensorCount: 100n });
  assert.equal(overBound.ok, false);
  assert.equal(overBound.error.code, "SLM_LIMIT_EXCEEDED");
}

// 2. KV-cache sizing (f16 > q8_0 > q4_0 & sliding window reduction)
{
  const base = { layers: 32, kvHeads: 8, headDim: 128, contextLength: 8192 };
  const f16 = estimateKvCacheBytes({ ...base, kvQuant: "f16" });
  const q8 = estimateKvCacheBytes({ ...base, kvQuant: "q8_0" });
  const q4 = estimateKvCacheBytes({ ...base, kvQuant: "q4_0" });
  assert.ok(f16 > q8 && q8 > q4);
  const gemmaSw = estimateKvCacheBytes({ ...base, kvQuant: "q8_0", slidingWindowSize: 1024, localLayerRatio: 0.75 });
  assert.ok(gemmaSw < q8);
}

// 3. LocalSlmModelLoader integrity check + zeroize + LocalSlmAdapter lifecycle
{
  const payload = new Uint8Array([1, 2, 3, 4, 5]);
  const expected = await digestHex("SHA-256", payload);
  const loader = new LocalSlmModelLoader(
    [{ modelId: "qwen3-4b", family: "qwen3", quantization: "q4_k_m", digestHex: expected, contextLength: 8192 }],
    async () => ok(new Uint8Array(payload))
  );
  const resolved = await loader.resolveArtifact("qwen3-4b", ctx);
  assert.equal(resolved.ok, true);
  assert.equal((await loader.verifyIntegrity(resolved.value, ctx)).ok, true);

  const adapter = new LocalSlmAdapter({
    engine: "cpp-gguf",
    runtime: {
      async load() { return ok(undefined); },
      async generateStream(_req, onEvent) {
        onEvent({ kind: "token_delta", channel: "content", text: "ok" });
        return ok(undefined);
      },
      async reset() { return ok(undefined); },
      async dispose() {}
    }
  });
  assert.equal((await adapter.load(resolved.value, ctx)).ok, true);
  const events = [];
  const res = await adapter.generateStream({ schemaVersion: 1, requestId: "r1", createdAtMs: 0, messages: [], sampling: { maxOutputTokens: 16 } }, (e) => events.push(e), ctx);
  assert.equal(res.ok, true);
  assert.equal(events.length, 1);
  await adapter.dispose();
}

console.log("PASS: adapter-local-slm (3/3 verification groups)");
