// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export { createSlmError } from "./errors.js";
export type { SlmError, SlmErrorCode } from "./errors.js";

export { SLM_MODEL_PROFILES } from "./models.js";
export type {
  SlmModelFamily,
  SlmModelProfile,
  SlmQuantization,
  SlmReasoningDelimiters,
  SlmReasoningMode
} from "./models.js";

export { DEFAULT_SLM_PROMPT_BOUNDS } from "./prompt.js";
export type {
  SlmContentPart,
  SlmMessage,
  SlmMessageRole,
  SlmPromptBounds,
  SlmPromptRequest,
  SlmReasoningConfig,
  SlmResponseFormat,
  SlmSamplingConfig,
  SlmTextPart,
  SlmToolCallPart,
  SlmToolDefinition,
  SlmToolResultPart
} from "./prompt.js";

export type {
  SlmDoneEvent,
  SlmFinishReason,
  SlmReasoningBoundaryEvent,
  SlmStreamChannel,
  SlmStreamEnvelope,
  SlmStreamPayload,
  SlmTelemetryEvent,
  SlmTokenDeltaEvent,
  SlmToolCallDeltaEvent
} from "./stream.js";

export type {
  SlmDeviceClass,
  SlmLatencyMetrics,
  SlmMemoryMetrics,
  SlmResourceBudget,
  SlmResourceTelemetrySnapshot,
  SlmThermalMetrics,
  SlmThermalState,
  SlmTokenUsage
} from "./telemetry.js";

export { DEFAULT_SLM_FEATURE_FLAGS, negotiateSlmCapabilities } from "./features.js";
export type {
  NegotiatedSlmFeatures,
  SlmCapabilities,
  SlmFeatureFlags,
  SlmFeaturePolicy
} from "./features.js";

export {
  SLM_SCHEMA_VERSION,
  parseSlmPromptJson,
  serializeSlmStreamEnvelope,
  validateSlmPromptRequest
} from "./schemas.js";

export type {
  SlmBackendPort,
  SlmModelArtifactDescriptor,
  SlmModelLoaderPort,
  SlmResourceMonitorPort,
  SlmTelemetryPort,
  SlmTokenizerPort
} from "./ports/index.js";

export { SlmEngine } from "./slm-engine.js";
export type { SlmEngineConfig, SlmEngineState } from "./slm-engine.js";
