// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { AiError } from "./errors.js";

export type AiCapability = "text" | "json" | "tools" | "streaming" | "vision";

export interface ModelDescriptor {
  readonly id: string;
  readonly provider: string;
  readonly capabilities: readonly AiCapability[];
  readonly maxInputChars: number;
  readonly priority: number;
}

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
  readonly toolCallId?: string;
}

export interface ToolCallRequest {
  readonly id: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly idempotencyKey?: string;
}

export interface ModelRequest {
  readonly modelId: string;
  readonly messages: readonly ChatMessage[];
  readonly promptHash?: string;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly allowedTools?: readonly string[];
  readonly timeoutMs?: number;
}

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly latencyMs: number;
}

export interface ModelResponse {
  readonly modelId: string;
  readonly content: string;
  readonly toolCalls: readonly ToolCallRequest[];
  readonly usage: ModelUsage;
  readonly finishReason: "stop" | "tool_calls" | "length" | "error";
}

export type AiStreamEvent =
  | { readonly type: "start"; readonly seq: number; readonly modelId: string; readonly atMs: number }
  | { readonly type: "delta"; readonly seq: number; readonly text: string }
  | { readonly type: "tool_call"; readonly seq: number; readonly call: ToolCallRequest }
  | { readonly type: "tool_result"; readonly seq: number; readonly callId: string; readonly ok: boolean; readonly output: unknown }
  | { readonly type: "usage"; readonly seq: number; readonly usage: ModelUsage }
  | { readonly type: "done"; readonly seq: number; readonly finishReason: ModelResponse["finishReason"] }
  | { readonly type: "error"; readonly seq: number; readonly error: AiError };

export interface ModelProviderPort {
  readonly descriptors: readonly ModelDescriptor[];
  generate(request: ModelRequest, context: ExecutionContext): Promise<Result<ModelResponse, AiError>>;
  stream?(request: ModelRequest, context: ExecutionContext): AsyncIterable<AiStreamEvent>;
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly maxPayloadBytes: number;
  readonly timeoutMs: number;
  readonly idempotent: boolean;
  validateArgs(args: Readonly<Record<string, unknown>>): Result<Readonly<Record<string, unknown>>, AiError>;
  execute(args: Readonly<Record<string, unknown>>, context: ExecutionContext): Promise<Result<unknown, AiError>>;
}

export interface ToolPolicyPort {
  authorize(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
    context: ExecutionContext
  ): Promise<Result<boolean, AiError>>;
}

export interface AiRuntimeDeps {
  readonly clock: ClockProvider;
  readonly provider: ModelProviderPort;
  readonly toolPolicy?: ToolPolicyPort;
}
