// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { VlmError } from "./errors.js";

export const VLM_SCHEMA_VERSION = 1 as const;

export type VlmModelFamily = "smolvlm2" | "moondream2" | "florence2" | "custom";

export type VlmCapability =
  | "caption"
  | "dense_caption"
  | "vqa"
  | "ocr"
  | "detect"
  | "point"
  | "grounding"
  | "region_caption"
  | "segmentation_poly"
  | "multi_image"
  | "video_frames"
  | "streaming";

export type VlmTaskKind =
  | "caption"
  | "dense_caption"
  | "vqa"
  | "ocr"
  | "detect"
  | "point"
  | "grounding"
  | "region_caption"
  | "segmentation_poly";

export interface VlmFeatureFlags {
  readonly streaming: boolean;
  readonly grounding: boolean;
  readonly ocr: boolean;
  readonly multiImage: boolean;
  readonly telemetry: boolean;
}

export interface VlmModelDescriptor {
  readonly schemaVersion: 1;
  readonly modelId: string;
  readonly family: VlmModelFamily;
  readonly variant: string;
  readonly capabilities: readonly VlmCapability[];
  readonly maxImagesPerPrompt: number;
  readonly maxImageWidth: number;
  readonly maxImageHeight: number;
  readonly maxPromptTokens: number;
  readonly maxOutputTokens: number;
  readonly estimatedWeightsBytes: number;
  readonly estimatedScratchBytes: number;
}

export type VlmImageMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/rgb24" | "image/rgba32";

export type VlmImageSource =
  | {
      readonly kind: "bytes";
      readonly mimeType: VlmImageMimeType;
      readonly width: number;
      readonly height: number;
      readonly data: Uint8Array;
      readonly sha256Hex?: string;
    }
  | {
      readonly kind: "handle";
      readonly handleId: string;
      readonly mimeType: VlmImageMimeType;
      readonly width: number;
      readonly height: number;
      readonly byteLength: number;
      readonly sha256Hex?: string;
    };

export interface VlmImageInput {
  readonly imageId: string;
  readonly source: VlmImageSource;
  readonly frameIndex?: number;
  readonly timestampMs?: number;
  readonly label?: string;
  readonly sensitive?: boolean;
}

export interface NormalizedBBox {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export interface PixelBBox {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
  readonly imageWidth: number;
  readonly imageHeight: number;
}

export interface VlmPoint {
  readonly x: number;
  readonly y: number;
  readonly label?: string;
  readonly confidence?: number;
}

export interface VlmDetection {
  readonly detectionId: string;
  readonly imageId: string;
  readonly label: string;
  readonly bbox: NormalizedBBox;
  readonly confidence?: number;
  readonly textSpan?: { readonly start: number; readonly end: number };
  readonly attributes?: Readonly<Record<string, string | number | boolean>>;
}

export interface VlmOcrBlock {
  readonly blockId: string;
  readonly imageId: string;
  readonly text: string;
  readonly bbox: NormalizedBBox;
  readonly confidence?: number;
  readonly lineIndex?: number;
}

export type VlmPromptPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly imageId: string }
  | { readonly type: "bbox_ref"; readonly bbox: NormalizedBBox; readonly label?: string };

export interface VlmGenerationParams {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly repetitionPenalty?: number;
  readonly seed?: number;
  readonly stopSequences?: readonly string[];
}

export interface VlmPromptEnvelope {
  readonly schemaVersion: 1;
  readonly requestId: string;
  readonly task: VlmTaskKind;
  readonly images: readonly VlmImageInput[];
  readonly parts: readonly VlmPromptPart[];
  readonly systemInstruction?: string;
  readonly generation?: VlmGenerationParams;
  readonly featureFlags?: Partial<VlmFeatureFlags>;
  readonly createdAtMs: number;
  readonly hlc?: string;
}

export type VlmBackendKind =
  | "webgpu"
  | "wasm_simd"
  | "onnx"
  | "gguf_native"
  | "metal"
  | "cuda"
  | "vulkan"
  | "cpu"
  | "unknown";

export type VlmThermalState = "nominal" | "fair" | "serious" | "critical" | "unknown";

export interface VlmMemoryBreakdown {
  readonly modelWeightsBytes: number;
  readonly visionEncoderBytes: number;
  readonly kvCacheBytes: number;
  readonly scratchpadBytes: number;
  readonly peakRamBytes: number;
  readonly peakVramBytes?: number;
}

export interface VlmLatencyTelemetry {
  readonly preprocessMs: number;
  readonly visionEncodeMs: number;
  readonly ttftMs: number;
  readonly decodeMs: number;
  readonly totalMs: number;
}

export interface VlmThroughputMetrics {
  readonly promptTokens: number;
  readonly generatedTokens: number;
  readonly imagePatches?: number;
  readonly tokensPerSecond: number;
}

export interface VlmResourceTelemetry {
  readonly schemaVersion: 1;
  readonly requestId: string;
  readonly modelId: string;
  readonly backend: VlmBackendKind;
  readonly capturedAtMs: number;
  readonly memory: VlmMemoryBreakdown;
  readonly latency: VlmLatencyTelemetry;
  readonly throughput: VlmThroughputMetrics;
  readonly thermalState: VlmThermalState;
  readonly degraded: boolean;
  readonly degradationReason?: string;
}

export interface VlmResourceBudget {
  readonly maxRamBytes: number;
  readonly maxVramBytes?: number;
  readonly maxLatencyMs: number;
  readonly maxConcurrentRequests: number;
  readonly maxThermalState: VlmThermalState;
}

export interface VlmInferenceResult {
  readonly text: string;
  readonly detections: readonly VlmDetection[];
  readonly points: readonly VlmPoint[];
  readonly ocrBlocks: readonly VlmOcrBlock[];
  readonly telemetry: VlmResourceTelemetry;
}

export type VlmStreamEvent =
  | { readonly kind: "started"; readonly modelId: string; readonly task: VlmTaskKind; readonly inputImageCount: number }
  | { readonly kind: "token_delta"; readonly text: string; readonly tokenId?: number; readonly logProb?: number; readonly isFinal?: boolean }
  | { readonly kind: "detection_delta"; readonly detection: VlmDetection }
  | { readonly kind: "point_delta"; readonly point: VlmPoint; readonly imageId: string }
  | { readonly kind: "ocr_delta"; readonly block: VlmOcrBlock }
  | { readonly kind: "telemetry"; readonly snapshot: VlmResourceTelemetry }
  | {
      readonly kind: "completed";
      readonly stopReason: "eos" | "max_tokens" | "stop_sequence" | "aborted";
      readonly finalText: string;
      readonly detections: readonly VlmDetection[];
      readonly points: readonly VlmPoint[];
      readonly ocrBlocks: readonly VlmOcrBlock[];
      readonly telemetry: VlmResourceTelemetry;
    }
  | { readonly kind: "error"; readonly error: VlmError };

export interface VlmStreamEnvelope {
  readonly schemaVersion: 1;
  readonly requestId: string;
  readonly seq: number;
  readonly emittedAtMs: number;
  readonly hlc?: string;
  readonly event: VlmStreamEvent;
}
