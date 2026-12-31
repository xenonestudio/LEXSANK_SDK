// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export const MCP_SCHEMA_VERSION = 1 as const;

export type McpJsonType = "string" | "number" | "integer" | "boolean" | "object" | "array" | "null";

export interface McpJsonSchema {
  readonly type: McpJsonType;
  readonly description?: string;
  readonly enum?: readonly (string | number | boolean | null)[];
  readonly properties?: Readonly<Record<string, McpJsonSchema>>;
  readonly required?: readonly string[];
  readonly items?: McpJsonSchema;
  readonly additionalProperties?: boolean;
  readonly maxLength?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
}

export interface McpToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
}

export interface McpToolDescriptor {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly inputSchema: McpJsonSchema;
  readonly outputSchema?: McpJsonSchema;
  readonly annotations?: McpToolAnnotations;
  readonly tags?: readonly string[];
}

export interface McpToolCallRequest {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly callId: string;
  readonly toolName: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly timestampMs: number;
}

export interface McpContentBlock {
  readonly type: "text" | "json" | "resource_ref";
  readonly text?: string;
  readonly json?: unknown;
  readonly resourceUri?: string;
  readonly mimeType?: string;
}

export interface McpToolCallResult {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly callId: string;
  readonly toolName: string;
  readonly isError: boolean;
  readonly content: readonly McpContentBlock[];
  readonly durationMs: number;
  readonly timestampMs: number;
}

export interface McpResourceDescriptor {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly uri: string;
  readonly name: string;
  readonly description?: string;
  readonly mimeType?: string;
  readonly maxSizeBytes?: number;
  readonly cacheTtlMs?: number;
}

export interface McpResourcePayload {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly uri: string;
  readonly mimeType: string;
  readonly text?: string;
  readonly bytes?: Uint8Array;
  readonly digestHex?: string;
  readonly timestampMs: number;
}

export interface McpPromptArgument {
  readonly name: string;
  readonly description?: string;
  readonly required: boolean;
  readonly schema?: McpJsonSchema;
}

export interface McpPromptMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface McpPromptTemplate {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly arguments: readonly McpPromptArgument[];
  readonly messages: readonly McpPromptMessage[];
}

export interface McpRenderedPrompt {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly name: string;
  readonly messages: readonly McpPromptMessage[];
  readonly timestampMs: number;
}

export interface McpContextChunk {
  readonly id: string;
  readonly sourceUri: string;
  readonly mimeType: string;
  readonly content: string;
  readonly priority: number;
  readonly estimatedChars: number;
  readonly redacted: boolean;
}

export interface McpContextBudget {
  readonly maxChunks: number;
  readonly maxTotalChars: number;
  readonly truncateOverflow: boolean;
}

export interface McpContextEnvelope {
  readonly schemaVersion: typeof MCP_SCHEMA_VERSION;
  readonly chunks: readonly McpContextChunk[];
  readonly totalChars: number;
  readonly droppedCount: number;
  readonly timestampMs: number;
}
