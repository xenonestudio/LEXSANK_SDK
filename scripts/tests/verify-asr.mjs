// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  ASR_SCHEMA_VERSION,
  AsrEngine,
  negotiateCapabilities,
  parseAsrEnvelopeJson,
  serializeAsrEnvelopeCanonical,
  validateAsrTranscriptResultV1
} from "../../packages/level-1/core-asr/dist/index.js";

const ctx = { tenantId: "tenant-asr", correlationId: "corr-asr-01" };

// 1. Schema v1 validation & anti-prototype pollution
{
  const valid = validateAsrTranscriptResultV1({
    schemaVersion: 1,
    text: "hola mundo",
    isFinal: true,
    pass: "second_pass",
    timestampMs: 1200,
    words: [{ word: "hola", startMs: 0, endMs: 500, confidence: 0.98 }],
    detectedLanguage: { languageCode: "ES", confidence: 0.95 }
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.value.detectedLanguage.languageCode, "es");

  const badVer = validateAsrTranscriptResultV1({ schemaVersion: 2, text: "x", isFinal: false, pass: "streaming", timestampMs: 0 });
  assert.equal(badVer.ok, false);
  assert.equal(badVer.error.code, "ASR_UNSUPPORTED_SCHEMA_VERSION");

  const polluted = parseAsrEnvelopeJson('{"__proto__":{"polluted":true},"schemaVersion":1}');
  assert.equal(polluted.ok, false);
  assert.equal(polluted.error.code, "ASR_PROTOTYPE_POLLUTION_BLOCKED");

  const roundtrip = parseAsrEnvelopeJson(serializeAsrEnvelopeCanonical({
    schemaVersion: ASR_SCHEMA_VERSION,
    sessionId: "s-1",
    sequence: 0,
    emittedAtMs: 1000,
    payload: valid.value
  }));
  assert.equal(roundtrip.ok, true);
  assert.equal(roundtrip.value.payload.text, "hola mundo");
}

// 2. Capability negotiation (optional vs strict)
{
  const caps = {
    streaming: true,
    secondPass: true,
    wordTimestamps: false,
    vad: true,
    languageId: true,
    supportedSampleRatesHz: [16000],
    maxChannels: 1,
    supportsLanguageHint: true,
    supportsHotwords: false,
    adapterName: "mock-tinyasr",
    adapterVersion: "0.1.0"
  };
  const requested = { streaming: true, secondPass: true, wordTimestamps: true, vad: true, languageId: true };
  const opt = negotiateCapabilities(requested, caps, { mode: "optional", required: {} });
  assert.equal(opt.ok, true);
  assert.equal(opt.value.active.wordTimestamps, false);
  assert.deepEqual(opt.value.degraded, ["wordTimestamps"]);

  const strict = negotiateCapabilities(requested, caps, { mode: "strict", required: {} });
  assert.equal(strict.ok, false);
  assert.equal(strict.error.code, "ASR_UNSUPPORTED_FEATURE");
}

// 3. AsrEngine full pipeline: VAD -> LID -> ASR -> finalize -> reset -> dispose
{
  const clock = new FixedClock(50_000);
  const hlcClock = new BoundedHlcClock("node-asr", clock);
  let vadCalls = 0;
  let lidCalls = 0;
  let asrPushCalls = 0;
  let lastHint = undefined;
  let backendResetCalls = 0;
  let backendDisposeCalls = 0;

  const backend = {
    capabilities: {
      streaming: true,
      secondPass: true,
      wordTimestamps: true,
      vad: true,
      languageId: true,
      supportedSampleRatesHz: [16000],
      maxChannels: 1,
      supportsLanguageHint: true,
      supportsHotwords: false,
      adapterName: "mock-asr",
      adapterVersion: "1.0.0"
    },
    async init() { return ok(undefined); },
    async pushAudio(_chunk, _ctx, hint) {
      asrPushCalls += 1;
      lastHint = hint;
      return ok({ schemaVersion: 1, text: "hola", isFinal: false, pass: "streaming", timestampMs: 500 });
    },
    async finalize() {
      return ok({ schemaVersion: 1, text: "hola mundo", isFinal: true, pass: "second_pass", timestampMs: 1000 });
    },
    async reset() { backendResetCalls += 1; return ok(undefined); },
    async dispose() { backendDisposeCalls += 1; return ok(undefined); }
  };

  const engine = new AsrEngine({
    sessionId: "sess-1",
    clock,
    hlcClock,
    backend,
    vad: {
      isReady: true,
      async hasSpeech(chunk) {
        vadCalls += 1;
        return ok(chunk.sequence > 0);
      }
    },
    languageId: {
      isReady: true,
      async detect() {
        lidCalls += 1;
        return ok({ languageCode: "es", confidence: 0.99 });
      }
    },
    requestedFeatures: { streaming: true, secondPass: true, wordTimestamps: true, vad: true, languageId: true }
  });

  const initRes = await engine.init(ctx);
  assert.equal(initRes.ok, true);
  assert.equal(engine.getState(), "ready");

  // Silence chunk -> dropped by VAD, LID and ASR not called
  const c0 = await engine.pushAudio({ pcm: new Float32Array(1600), format: "f32_le", sampleRateHz: 16000, channels: 1, sequence: 0, timestampMs: 0 }, ctx);
  assert.equal(c0.ok, true);
  assert.equal(c0.value, null);
  assert.equal(vadCalls, 1);
  assert.equal(lidCalls, 0);
  assert.equal(asrPushCalls, 0);

  // Speech chunk -> triggers LID once, then ASR with hint "es"
  const c1 = await engine.pushAudio({ pcm: new Float32Array(1600), format: "f32_le", sampleRateHz: 16000, channels: 1, sequence: 1, timestampMs: 100 }, ctx);
  assert.equal(c1.ok, true);
  assert.equal(c1.value.payload.text, "hola");
  assert.equal(c1.value.hlc?.nodeId, "node-asr");
  assert.equal(typeof c1.value.digestHex, "string");
  assert.equal(lidCalls, 1);
  assert.equal(lastHint, "es");

  // Non-monotonic sequence rejected
  const badSeq = await engine.pushAudio({ pcm: new Float32Array(1600), format: "f32_le", sampleRateHz: 16000, channels: 1, sequence: 1, timestampMs: 200 }, ctx);
  assert.equal(badSeq.ok, false);
  assert.equal(badSeq.error.code, "ASR_INVALID_AUDIO");

  // Oversized chunk rejected
  const bigChunk = await engine.pushAudio({ pcm: new Float32Array(200_000), format: "f32_le", sampleRateHz: 16000, channels: 1, sequence: 2, timestampMs: 300 }, ctx);
  assert.equal(bigChunk.ok, false);
  assert.equal(bigChunk.error.code, "ASR_LIMIT_EXCEEDED");

  // Finalize emits second_pass envelope
  const fin = await engine.finalize(ctx);
  assert.equal(fin.ok, true);
  assert.equal(fin.value.payload.pass, "second_pass");
  assert.equal(fin.value.payload.isFinal, true);
  assert.equal(engine.getState(), "ready");

  // AbortSignal cancellation
  const ac = new AbortController();
  ac.abort();
  const abRes = await engine.finalize({ ...ctx, signal: ac.signal });
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "ASR_ABORTED");

  // Reset & Dispose lifecycle
  assert.equal((await engine.reset()).ok, true);
  assert.equal(backendResetCalls, 1);
  assert.equal((await engine.dispose()).ok, true);
  assert.equal(backendDisposeCalls, 1);
  assert.equal(engine.getState(), "closed");
}

console.log("PASS: core-asr (3/3 verification groups)");
