// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

export { createMcpError } from "./errors.js";
export type { McpError, McpErrorCode } from "./errors.js";
export { MCP_SCHEMA_VERSION } from "./types.js";
export type {
  McpContentBlock,
  McpContextBudget,
  McpContextChunk,
  McpContextEnvelope,
  McpJsonSchema,
  McpJsonType,
  McpPromptArgument,
  McpPromptMessage,
  McpPromptTemplate,
  McpRenderedPrompt,
  McpResourceDescriptor,
  McpResourcePayload,
  McpToolAnnotations,
  McpToolCallRequest,
  McpToolCallResult,
  McpToolDescriptor
} from "./types.js";
export { validateJsonAgainstSchema } from "./json-schema.js";
export { PromptRegistry, ResourceRegistry, ToolRegistry } from "./registries.js";
export {
  McpEngine,
  buildContextEnvelope,
  type McpEngineOptions,
  type McpResourceReaderPort,
  type McpToolInvokerPort
} from "./mcp-engine.js";
