// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { digestHex } from "../../packages/level-0/core-crypto/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  SileroVadRunner,
  TinyAsrAdapter,
  normalizePcmToFloat32,
  verifyModelBytes
} from "../../packages/adapters/tinyasr/dist/index.js";

const ctx = { tenantId: "tenant-t", correlationId: "corr-tinyasr-01" };

// 1. Model integrity SHA-256 verification + zeroize on mismatch
{
  const good = new Uint8Array([10, 20, 30, 40]);
  const expected = await digestHex("SHA-256", good);
  const okRes = await verifyModelBytes(good, expected, 1024, "tinyasr-int4", ctx);
  assert.equal(okRes.ok, true);

  const bad = new Uint8Array([10, 20, 30, 99]);
  const failRes = await verifyModelBytes(bad, expected, 1024, "tinyasr-int4", ctx);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.error.code, "ASR_MODEL_INTEGRITY_FAILED");
  assert.deepEqual([...bad], [0, 0, 0, 0], "tampered bytes must be zeroized");
}

// 2. Silero VAD hysteresis (minSpeechMs / hangoverMs)
{
  let prob = 0.8;
  const vad = new SileroVadRunner({ enabled: true, minSpeechMs: 150, hangoverMs: 300 }, async () => ok(prob));
  const chunk = { pcm: new Float32Array(1600), format: "f32_le", sampleRateHz: 16000, channels: 1, sequence: 0, timestampMs: 0, durationMs: 100 };
  assert.equal((await vad.hasSpeech(chunk, ctx)).value, false, "100ms < 150ms minSpeechMs");
  assert.equal((await vad.hasSpeech(chunk, ctx)).value, true, "200ms >= 150ms triggers speech");
  prob = 0.1;
  assert.equal((await vad.hasSpeech(chunk, ctx)).value, true, "100ms < 300ms hangover stays in speech");
  assert.equal((await vad.hasSpeech(chunk, ctx)).value, true, "200ms < 300ms hangover stays in speech");
  assert.equal((await vad.hasSpeech(chunk, ctx)).value, false, "300ms >= 300ms returns to silence");
}

// 3. TinyAsrAdapter lifecycle + Int16 normalization
{
  const norm = normalizePcmToFloat32({ pcm: new Int16Array([0, 16384, -32768]), format: "i16_le", sampleRateHz: 16000, channels: 1, sequence: 0, timestampMs: 0 });
  assert.equal(norm[0], 0);
  assert.equal(norm[1], 0.5);
  assert.equal(norm[2], -1);

  const adapter = new TinyAsrAdapter({
    mode: "wasm",
    runtime: {
      async init() { return ok(undefined); },
      async pushPcmFloat32() { return ok({ schemaVersion: 1, text: "hola", isFinal: false, pass: "streaming", timestampMs: 100 }); },
      async finalize() { return ok({ schemaVersion: 1, text: "hola mundo", isFinal: true, pass: "second_pass", timestampMs: 500 }); },
      async reset() { return ok(undefined); },
      async dispose() { return ok(undefined); }
    }
  });
  const beforeInit = await adapter.finalize(ctx);
  assert.equal(beforeInit.ok, false);
  assert.equal(beforeInit.error.code, "ASR_MODEL_NOT_LOADED");
  assert.equal((await adapter.init(ctx)).ok, true);
  const push = await adapter.pushAudio({ pcm: new Int16Array(1600), format: "i16_le", sampleRateHz: 16000, channels: 1, sequence: 0, timestampMs: 0 }, ctx, "es");
  assert.equal(push.ok, true);
  assert.equal(push.value.text, "hola");
  assert.equal((await adapter.finalize(ctx)).value.text, "hola mundo");
  await adapter.dispose();
}

console.log("PASS: adapter-tinyasr (3/3 verification groups)");
