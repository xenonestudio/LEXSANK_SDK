// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { BoundedHlcClock, ClockProvider } from "@lexsank/core-time";
import { createAsrError, type AsrError } from "./errors.js";
import { DEFAULT_ASR_FEATURE_FLAGS, negotiateCapabilities, type NegotiatedFeatures } from "./features.js";
import type { AsrBackendPort, AsrTelemetryPort, LanguageIdPort, VadPort } from "./ports/index.js";
import { ASR_SCHEMA_VERSION, validateAsrTranscriptResultV1 } from "./schemas.js";
import {
  DEFAULT_ASR_AUDIO_BOUNDS,
  type AsrAudioBounds,
  type AsrFeatureFlags,
  type AsrFeaturePolicy,
  type AsrSessionMetrics,
  type AsrSessionState,
  type AsrTranscriptEnvelope,
  type AsrTranscriptResult,
  type AudioChunkInput,
  type LanguageDetection
} from "./types.js";

export interface AsrEngineConfig {
  readonly sessionId: string;
  readonly clock: ClockProvider;
  readonly backend: AsrBackendPort;
  readonly hlcClock?: BoundedHlcClock;
  readonly vad?: VadPort;
  readonly languageId?: LanguageIdPort;
  readonly telemetry?: AsrTelemetryPort;
  readonly requestedFeatures?: AsrFeatureFlags;
  readonly featurePolicy?: AsrFeaturePolicy;
  readonly bounds?: AsrAudioBounds;
  readonly languageHint?: string;
}

export class AsrEngine {
  private readonly sessionId: string;
  private readonly clock: ClockProvider;
  private readonly backend: AsrBackendPort;
  private readonly hlcClock: BoundedHlcClock | undefined;
  private readonly vad: VadPort | undefined;
  private readonly languageId: LanguageIdPort | undefined;
  private readonly telemetry: AsrTelemetryPort | undefined;
  private readonly requestedFeatures: AsrFeatureFlags;
  private readonly featurePolicy: AsrFeaturePolicy;
  private readonly bounds: AsrAudioBounds;
  private readonly configuredLanguageHint: string | undefined;

  private state: AsrSessionState = "idle";
  private activeFeatures: AsrFeatureFlags = DEFAULT_ASR_FEATURE_FLAGS;
  private detectedLanguage: LanguageDetection | undefined;
  private lastSequence = -1;
  private envelopeSequence = 0;
  private transientBuffers: Uint8Array[] = [];
  private contextBytesHeld = 0;

  private chunksReceived = 0;
  private chunksDroppedSilence = 0;
  private samplesProcessed = 0;
  private audioDurationMs = 0;
  private partialEmissions = 0;
  private finalEmissions = 0;
  private lidInvocations = 0;
  private errorsCount = 0;

  public constructor(config: AsrEngineConfig) {
    this.sessionId = config.sessionId;
    this.clock = config.clock;
    this.backend = config.backend;
    this.hlcClock = config.hlcClock;
    this.vad = config.vad;
    this.languageId = config.languageId;
    this.telemetry = config.telemetry;
    this.requestedFeatures = config.requestedFeatures ?? DEFAULT_ASR_FEATURE_FLAGS;
    this.featurePolicy = config.featurePolicy ?? { mode: "optional", required: {} };
    this.bounds = config.bounds ?? DEFAULT_ASR_AUDIO_BOUNDS;
    this.configuredLanguageHint = config.languageHint;
  }

  public getState(): AsrSessionState {
    return this.state;
  }

  public getMetrics(): AsrSessionMetrics {
    return {
      chunksReceived: this.chunksReceived,
      chunksDroppedSilence: this.chunksDroppedSilence,
      samplesProcessed: this.samplesProcessed,
      audioDurationMs: this.audioDurationMs,
      partialEmissions: this.partialEmissions,
      finalEmissions: this.finalEmissions,
      lidInvocations: this.lidInvocations,
      errorsCount: this.errorsCount
    };
  }

  private recordError(error: AsrError): AsrError {
    this.errorsCount += 1;
    this.telemetry?.onError?.(this.sessionId, error);
    return error;
  }

  private zeroizeTransient(): void {
    for (const buf of this.transientBuffers) {
      zeroize(buf);
    }
    this.transientBuffers = [];
    this.contextBytesHeld = 0;
  }

  private async buildEnvelope(payload: AsrTranscriptResult): Promise<AsrTranscriptEnvelope> {
    const emittedAtMs = this.clock.nowMs();
    const seq = this.envelopeSequence++;
    const hlc = this.hlcClock?.now();
    const envelopeDigest = await digestHex("SHA-256", canonicalJson({
      schemaVersion: ASR_SCHEMA_VERSION,
      sessionId: this.sessionId,
      sequence: seq,
      emittedAtMs,
      payload
    }));
    return {
      schemaVersion: ASR_SCHEMA_VERSION,
      sessionId: this.sessionId,
      sequence: seq,
      emittedAtMs,
      ...(hlc !== undefined ? { hlc } : {}),
      digestHex: envelopeDigest,
      payload
    };
  }

  private validateChunk(chunk: AudioChunkInput): Result<void, AsrError> {
    if (!this.bounds.allowedSampleRatesHz.includes(chunk.sampleRateHz)) {
      return err(createAsrError("ASR_INVALID_AUDIO", `Unsupported sample rate: ${chunk.sampleRateHz}`));
    }
    if (chunk.channels < 1 || chunk.channels > this.bounds.maxChannels) {
      return err(createAsrError("ASR_INVALID_AUDIO", `Invalid channel count: ${chunk.channels}`));
    }
    if (chunk.pcm.length > this.bounds.maxChunkSamples) {
      return err(createAsrError("ASR_LIMIT_EXCEEDED", "Audio chunk exceeds maxChunkSamples"));
    }
    if (!Number.isFinite(chunk.timestampMs) || chunk.timestampMs < 0) {
      return err(createAsrError("ASR_INVALID_AUDIO", "Audio chunk timestampMs must be finite and non-negative"));
    }
    if (!Number.isInteger(chunk.sequence) || chunk.sequence <= this.lastSequence) {
      return err(createAsrError("ASR_INVALID_AUDIO", "Audio chunk sequence must be strictly monotonic"));
    }
    const estDurationMs = chunk.durationMs ?? (chunk.pcm.length / chunk.sampleRateHz) * 1000;
    if (this.audioDurationMs + estDurationMs > this.bounds.maxAudioDurationMs) {
      return err(createAsrError("ASR_LIMIT_EXCEEDED", "Session exceeds maxAudioDurationMs"));
    }
    return ok(undefined);
  }

  public async init(ctx: ExecutionContext): Promise<Result<NegotiatedFeatures, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(this.recordError(createAsrError("ASR_ABORTED", active.error.message)));
    }
    if (this.state !== "idle") {
      return err(this.recordError(createAsrError("ASR_INVALID_STATE", `Cannot init from state '${this.state}'`)));
    }
    this.state = "initializing";

    const negotiated = negotiateCapabilities(
      this.requestedFeatures,
      this.backend.capabilities,
      this.featurePolicy
    );
    if (!negotiated.ok) {
      this.state = "error";
      return err(this.recordError(negotiated.error));
    }

    const backendInit = await this.backend.init(ctx);
    if (!backendInit.ok) {
      this.state = "error";
      return err(this.recordError(backendInit.error));
    }

    if (negotiated.value.active.vad && this.vad?.init) {
      const vadInit = await this.vad.init(ctx);
      if (!vadInit.ok) {
        this.state = "error";
        return err(this.recordError(vadInit.error));
      }
    }
    if (negotiated.value.active.languageId && this.languageId?.init) {
      const lidInit = await this.languageId.init(ctx);
      if (!lidInit.ok) {
        this.state = "error";
        return err(this.recordError(lidInit.error));
      }
    }

    this.activeFeatures = negotiated.value.active;
    this.state = "ready";
    return negotiated;
  }

  public async pushAudio(
    chunk: AudioChunkInput,
    ctx: ExecutionContext
  ): Promise<Result<AsrTranscriptEnvelope | null, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(this.recordError(createAsrError("ASR_ABORTED", active.error.message)));
    }
    if (this.state !== "ready" && this.state !== "streaming") {
      return err(this.recordError(createAsrError("ASR_INVALID_STATE", `Cannot pushAudio in state '${this.state}'`)));
    }
    const valid = this.validateChunk(chunk);
    if (!valid.ok) {
      return err(this.recordError(valid.error));
    }

    this.state = "streaming";
    this.lastSequence = chunk.sequence;
    this.chunksReceived += 1;
    this.samplesProcessed += chunk.pcm.length;
    this.audioDurationMs += chunk.durationMs ?? (chunk.pcm.length / chunk.sampleRateHz) * 1000;

    // 1. Strict VAD gate
    if (this.activeFeatures.vad && this.vad) {
      const vadRes = await this.vad.hasSpeech(chunk, ctx);
      if (!vadRes.ok) {
        return err(this.recordError(vadRes.error));
      }
      if (!vadRes.value) {
        this.chunksDroppedSilence += 1;
        this.telemetry?.onMetrics?.(this.sessionId, this.getMetrics());
        return ok(null);
      }
    }

    // Track bounded transient PCM copy only for hygiene enforcement if within cap
    const nextBytes = this.contextBytesHeld + chunk.pcm.byteLength;
    if (nextBytes <= this.bounds.maxContextBytes) {
      const view = new Uint8Array(chunk.pcm.buffer, chunk.pcm.byteOffset, chunk.pcm.byteLength);
      const copy = new Uint8Array(view.byteLength);
      copy.set(view);
      this.transientBuffers.push(copy);
      this.contextBytesHeld = nextBytes;
    }

    // 2. Strict LID gate (only once when no hint/detection exists)
    if (
      this.activeFeatures.languageId &&
      this.languageId &&
      this.configuredLanguageHint === undefined &&
      this.detectedLanguage === undefined
    ) {
      this.lidInvocations += 1;
      const lidRes = await this.languageId.detect(chunk, ctx);
      if (!lidRes.ok) {
        return err(this.recordError(lidRes.error));
      }
      this.detectedLanguage = lidRes.value;
    }

    // 3. Backend ASR push
    const hint = this.configuredLanguageHint ?? this.detectedLanguage?.languageCode;
    const asrRes = await this.backend.pushAudio(chunk, ctx, hint);
    if (!asrRes.ok) {
      return err(this.recordError(asrRes.error));
    }
    if (asrRes.value === null) {
      this.telemetry?.onMetrics?.(this.sessionId, this.getMetrics());
      return ok(null);
    }

    const validated = validateAsrTranscriptResultV1(asrRes.value);
    if (!validated.ok) {
      return err(this.recordError(validated.error));
    }
    if (validated.value.isFinal) {
      this.finalEmissions += 1;
    } else {
      this.partialEmissions += 1;
    }
    const envelope = await this.buildEnvelope(validated.value);
    this.telemetry?.onMetrics?.(this.sessionId, this.getMetrics());
    return ok(envelope);
  }

  public async finalize(ctx: ExecutionContext): Promise<Result<AsrTranscriptEnvelope, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(this.recordError(createAsrError("ASR_ABORTED", active.error.message)));
    }
    if (this.state !== "ready" && this.state !== "streaming") {
      return err(this.recordError(createAsrError("ASR_INVALID_STATE", `Cannot finalize in state '${this.state}'`)));
    }
    this.state = "finalizing";
    const finRes = await this.backend.finalize(ctx);
    if (!finRes.ok) {
      this.state = "error";
      return err(this.recordError(finRes.error));
    }
    const validated = validateAsrTranscriptResultV1(finRes.value);
    if (!validated.ok) {
      this.state = "error";
      return err(this.recordError(validated.error));
    }
    this.finalEmissions += 1;
    const envelope = await this.buildEnvelope(validated.value);
    this.state = "ready";
    this.telemetry?.onMetrics?.(this.sessionId, this.getMetrics());
    return ok(envelope);
  }

  public async reset(): Promise<Result<void, AsrError>> {
    if (this.state === "closed") {
      return err(this.recordError(createAsrError("ASR_INVALID_STATE", "Cannot reset a closed engine")));
    }
    this.zeroizeTransient();
    this.detectedLanguage = undefined;
    this.lastSequence = -1;
    this.chunksReceived = 0;
    this.chunksDroppedSilence = 0;
    this.samplesProcessed = 0;
    this.audioDurationMs = 0;
    this.partialEmissions = 0;
    this.finalEmissions = 0;
    this.lidInvocations = 0;
    this.errorsCount = 0;

    await this.backend.reset();
    await this.vad?.reset?.();
    await this.languageId?.reset?.();
    if (this.state !== "idle") {
      this.state = "ready";
    }
    return ok(undefined);
  }

  public async dispose(): Promise<Result<void, AsrError>> {
    if (this.state === "closed") return ok(undefined);
    this.zeroizeTransient();
    await this.backend.dispose();
    await this.vad?.dispose?.();
    await this.languageId?.dispose?.();
    this.state = "closed";
    return ok(undefined);
  }
}
