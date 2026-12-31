// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject, scanAndRedactString } from "@lexsank/core-canonical";

export type McpErrorCode =
  | "MCP_ABORTED"
  | "MCP_INVALID_SCHEMA"
  | "MCP_VALIDATION_FAILED"
  | "MCP_DUPLICATE_ENTRY"
  | "MCP_NOT_FOUND"
  | "MCP_TOOL_INVOCATION_FAILED"
  | "MCP_RESOURCE_READ_FAILED"
  | "MCP_PROMPT_RENDER_FAILED"
  | "MCP_CONTEXT_BUDGET_EXCEEDED"
  | "MCP_SECURITY_VIOLATION"
  | "MCP_TRANSPORT_FAILURE"
  | "MCP_LIMIT_EXCEEDED";

export interface McpError {
  readonly code: McpErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createMcpError(
  code: McpErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>
): McpError {
  const safeMessage = scanAndRedactString(message);
  if (details === undefined) return { code, message: safeMessage };
  return {
    code,
    message: safeMessage,
    details: redactObject(details as Record<string, unknown>) as Readonly<Record<string, unknown>>
  };
}
