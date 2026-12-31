// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export type SlmModelFamily = "qwen3" | "gemma3" | "smollm3" | "phi4_mini";

export type SlmQuantization =
  | "fp16"
  | "bf16"
  | "int8"
  | "q8_0"
  | "q6_k"
  | "q5_k_m"
  | "q4_k_m"
  | "q4_0"
  | "iq4_xs"
  | "custom";

export type SlmReasoningMode = "none" | "optional" | "always";

export interface SlmReasoningDelimiters {
  readonly startToken: string;
  readonly endToken: string;
}

export interface SlmModelProfile {
  readonly family: SlmModelFamily;
  readonly displayName: string;
  readonly defaultContextLength: number;
  readonly maxSupportedContextLength: number;
  readonly reasoningMode: SlmReasoningMode;
  readonly reasoningDelimiters?: SlmReasoningDelimiters;
  readonly supportsToolCalling: boolean;
  readonly supportsSystemRole: boolean;
  readonly supportsStructuredJson: boolean;
  readonly supportsMultimodalTextOnlyFallback: boolean;
  readonly recommendedStopSequences: readonly string[];
  readonly defaultChatTemplateId: string;
}

export const SLM_MODEL_PROFILES: Readonly<Record<SlmModelFamily, SlmModelProfile>> = {
  qwen3: {
    family: "qwen3",
    displayName: "Qwen3",
    defaultContextLength: 32_768,
    maxSupportedContextLength: 131_072,
    reasoningMode: "optional",
    reasoningDelimiters: { startToken: "<think>", endToken: "</think>" },
    supportsToolCalling: true,
    supportsSystemRole: true,
    supportsStructuredJson: true,
    supportsMultimodalTextOnlyFallback: false,
    recommendedStopSequences: ["<|im_end|>"],
    defaultChatTemplateId: "qwen3-chatml"
  },
  gemma3: {
    family: "gemma3",
    displayName: "Gemma 3",
    defaultContextLength: 32_768,
    maxSupportedContextLength: 131_072,
    reasoningMode: "none",
    supportsToolCalling: false,
    supportsSystemRole: false,
    supportsStructuredJson: true,
    supportsMultimodalTextOnlyFallback: true,
    recommendedStopSequences: ["<end_of_turn>"],
    defaultChatTemplateId: "gemma3-turn"
  },
  smollm3: {
    family: "smollm3",
    displayName: "SmolLM3",
    defaultContextLength: 32_768,
    maxSupportedContextLength: 65_536,
    reasoningMode: "optional",
    reasoningDelimiters: { startToken: "<think>", endToken: "</think>" },
    supportsToolCalling: true,
    supportsSystemRole: true,
    supportsStructuredJson: true,
    supportsMultimodalTextOnlyFallback: false,
    recommendedStopSequences: ["<|im_end|>"],
    defaultChatTemplateId: "smollm3-chatml"
  },
  phi4_mini: {
    family: "phi4_mini",
    displayName: "Phi-4 Mini",
    defaultContextLength: 16_384,
    maxSupportedContextLength: 131_072,
    reasoningMode: "optional",
    reasoningDelimiters: { startToken: "<think>", endToken: "</think>" },
    supportsToolCalling: true,
    supportsSystemRole: true,
    supportsStructuredJson: true,
    supportsMultimodalTextOnlyFallback: false,
    recommendedStopSequences: ["<|end|>"],
    defaultChatTemplateId: "phi4-mini"
  }
};
