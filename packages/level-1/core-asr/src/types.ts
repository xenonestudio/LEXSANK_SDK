// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { HlcStamp } from "@lexsank/core-time";

export type AudioSampleFormat = "f32_le" | "i16_le";

export interface AudioChunkInput {
  readonly pcm: Float32Array | Int16Array;
  readonly format: AudioSampleFormat;
  readonly sampleRateHz: number;
  readonly channels: number;
  readonly sequence: number;
  readonly timestampMs: number;
  readonly durationMs?: number;
}

export interface AsrAudioBounds {
  readonly allowedSampleRatesHz: readonly number[];
  readonly maxChannels: number;
  readonly maxChunkSamples: number;
  readonly maxContextBytes: number;
  readonly maxAudioDurationMs: number;
}

export const DEFAULT_ASR_AUDIO_BOUNDS: AsrAudioBounds = {
  allowedSampleRatesHz: [16000],
  maxChannels: 1,
  maxChunkSamples: 16000 * 10,
  maxContextBytes: 3 * 1024 * 1024,
  maxAudioDurationMs: 60 * 60 * 1000
};

export interface WordTimestamp {
  readonly word: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly confidence?: number;
}

export interface LanguageDetection {
  readonly languageCode: string;
  readonly confidence: number;
}

export type AsrPassKind = "streaming" | "second_pass";

export interface AsrSegment {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly confidence?: number;
  readonly words?: readonly WordTimestamp[];
  readonly languageCode?: string;
}

export interface AsrTranscriptResult {
  readonly schemaVersion: 1;
  readonly text: string;
  readonly isFinal: boolean;
  readonly pass: AsrPassKind;
  readonly timestampMs: number;
  readonly segments?: readonly AsrSegment[];
  readonly words?: readonly WordTimestamp[];
  readonly detectedLanguage?: LanguageDetection;
}

export interface AsrTranscriptEnvelope {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly sequence: number;
  readonly emittedAtMs: number;
  readonly hlc?: HlcStamp;
  readonly digestHex?: string;
  readonly payload: AsrTranscriptResult;
}

export type AsrSessionState =
  | "idle"
  | "initializing"
  | "ready"
  | "streaming"
  | "finalizing"
  | "closed"
  | "error";

export interface AsrSessionMetrics {
  readonly chunksReceived: number;
  readonly chunksDroppedSilence: number;
  readonly samplesProcessed: number;
  readonly audioDurationMs: number;
  readonly partialEmissions: number;
  readonly finalEmissions: number;
  readonly lidInvocations: number;
  readonly errorsCount: number;
}

export interface AsrFeatureFlags {
  readonly streaming: boolean;
  readonly secondPass: boolean;
  readonly wordTimestamps: boolean;
  readonly vad: boolean;
  readonly languageId: boolean;
}

export interface AsrCapabilities extends AsrFeatureFlags {
  readonly supportedSampleRatesHz: readonly number[];
  readonly maxChannels: number;
  readonly supportsLanguageHint: boolean;
  readonly supportsHotwords: boolean;
  readonly adapterName: string;
  readonly adapterVersion: string;
}

export type FeatureDegradationMode = "strict" | "optional";

export interface AsrFeaturePolicy {
  readonly mode: FeatureDegradationMode;
  readonly required: Partial<AsrFeatureFlags>;
}

export interface AsrModelDescriptor {
  readonly modelId: string;
  readonly version: string;
  readonly sha256Hex: string;
  readonly sizeBytes: number;
  readonly format: "bin_gz" | "wasm" | "gguf" | "onnx" | "custom";
  readonly quantization?: string;
  readonly languageScope?: readonly string[];
}
