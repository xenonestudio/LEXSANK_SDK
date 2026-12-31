// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export { createAsrError } from "./errors.js";
export type { AsrError, AsrErrorCode } from "./errors.js";

export { DEFAULT_ASR_AUDIO_BOUNDS } from "./types.js";
export type {
  AsrAudioBounds,
  AsrCapabilities,
  AsrFeatureFlags,
  AsrFeaturePolicy,
  AsrModelDescriptor,
  AsrPassKind,
  AsrSegment,
  AsrSessionMetrics,
  AsrSessionState,
  AsrTranscriptEnvelope,
  AsrTranscriptResult,
  AudioChunkInput,
  AudioSampleFormat,
  FeatureDegradationMode,
  LanguageDetection,
  WordTimestamp
} from "./types.js";

export {
  ASR_SCHEMA_VERSION,
  parseAsrEnvelopeJson,
  serializeAsrEnvelopeCanonical,
  validateAsrTranscriptResultV1,
  validateLanguageDetection,
  validateWordTimestamp
} from "./schemas.js";
export type { AsrSchemaVersion } from "./schemas.js";

export { DEFAULT_ASR_FEATURE_FLAGS, negotiateCapabilities } from "./features.js";
export type { NegotiatedFeatures } from "./features.js";

export type {
  AsrBackendPort,
  AsrTelemetryPort,
  LanguageIdPort,
  ModelLoaderPort,
  VadPort
} from "./ports/index.js";

export { AsrEngine } from "./asr-engine.js";
export type { AsrEngineConfig } from "./asr-engine.js";
