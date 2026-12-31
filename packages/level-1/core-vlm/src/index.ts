// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export { createVlmError } from "./errors.js";
export type { VlmError, VlmErrorCode } from "./errors.js";

export { VLM_SCHEMA_VERSION } from "./types.js";
export type {
  NormalizedBBox,
  PixelBBox,
  VlmBackendKind,
  VlmCapability,
  VlmDetection,
  VlmFeatureFlags,
  VlmGenerationParams,
  VlmImageInput,
  VlmImageMimeType,
  VlmImageSource,
  VlmInferenceResult,
  VlmLatencyTelemetry,
  VlmMemoryBreakdown,
  VlmModelDescriptor,
  VlmModelFamily,
  VlmOcrBlock,
  VlmPoint,
  VlmPromptEnvelope,
  VlmPromptPart,
  VlmResourceBudget,
  VlmResourceTelemetry,
  VlmStreamEnvelope,
  VlmStreamEvent,
  VlmTaskKind,
  VlmThermalState,
  VlmThroughputMetrics
} from "./types.js";

export {
  applyNms,
  computeIoU,
  fromPixelBBox,
  toPixelBBox,
  validateNormalizedBBox
} from "./bbox.js";

export type {
  VlmBackendPort,
  VlmLoadedArtifact,
  VlmModelLoaderPort,
  VlmPreprocessPort,
  VlmTelemetryPort
} from "./ports.js";

export { VlmEngine } from "./vlm-engine.js";
export type { VlmEngineConfig, VlmEngineState } from "./vlm-engine.js";
