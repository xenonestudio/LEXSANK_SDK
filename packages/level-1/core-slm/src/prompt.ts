// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { HlcStamp } from "@lexsank/core-time";

export type SlmMessageRole = "system" | "user" | "assistant" | "tool";

export interface SlmTextPart {
  readonly kind: "text";
  readonly text: string;
}

export interface SlmToolCallPart {
  readonly kind: "tool_call";
  readonly callId: string;
  readonly name: string;
  readonly argumentsJson: string;
}

export interface SlmToolResultPart {
  readonly kind: "tool_result";
  readonly callId: string;
  readonly name: string;
  readonly content: string;
  readonly isError?: boolean;
}

export type SlmContentPart = SlmTextPart | SlmToolCallPart | SlmToolResultPart;

export interface SlmMessage {
  readonly role: SlmMessageRole;
  readonly parts: readonly SlmContentPart[];
  readonly name?: string;
  readonly reasoningText?: string;
}

export interface SlmToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parametersJsonSchema: Readonly<Record<string, unknown>>;
}

export interface SlmReasoningConfig {
  readonly enabled: boolean;
  readonly maxReasoningTokens?: number;
  readonly effort?: "low" | "medium" | "high";
  readonly emitReasoningChannel: boolean;
}

export interface SlmSamplingConfig {
  readonly temperature?: number;
  readonly topP?: number;
  readonly topK?: number;
  readonly minP?: number;
  readonly repetitionPenalty?: number;
  readonly frequencyPenalty?: number;
  readonly presencePenalty?: number;
  readonly maxOutputTokens: number;
  readonly seed?: number;
  readonly stopSequences?: readonly string[];
}

export interface SlmResponseFormat {
  readonly kind: "text" | "json_object" | "json_schema";
  readonly schemaName?: string;
  readonly jsonSchema?: Readonly<Record<string, unknown>>;
}

export interface SlmPromptBounds {
  readonly maxMessages: number;
  readonly maxMessageChars: number;
  readonly maxTotalPromptChars: number;
  readonly maxStopSequences: number;
  readonly maxTools: number;
}

export const DEFAULT_SLM_PROMPT_BOUNDS: SlmPromptBounds = {
  maxMessages: 256,
  maxMessageChars: 128_000,
  maxTotalPromptChars: 512_000,
  maxStopSequences: 16,
  maxTools: 64
};

export interface SlmPromptRequest {
  readonly schemaVersion: 1;
  readonly requestId: string;
  readonly sessionId?: string;
  readonly createdAtMs: number;
  readonly hlc?: HlcStamp;
  readonly messages: readonly SlmMessage[];
  readonly sampling: SlmSamplingConfig;
  readonly reasoning?: SlmReasoningConfig;
  readonly tools?: readonly SlmToolDefinition[];
  readonly responseFormat?: SlmResponseFormat;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}
