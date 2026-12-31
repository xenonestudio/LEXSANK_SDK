// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { compareLex, scanAndRedactString } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { createMcpError, type McpError } from "./errors.js";
import { validateJsonAgainstSchema } from "./json-schema.js";
import { PromptRegistry, ResourceRegistry, ToolRegistry } from "./registries.js";
import {
  MCP_SCHEMA_VERSION,
  type McpContextBudget,
  type McpContextChunk,
  type McpContextEnvelope,
  type McpRenderedPrompt,
  type McpResourcePayload,
  type McpToolCallRequest,
  type McpToolCallResult
} from "./types.js";

export interface McpToolInvokerPort {
  invoke(request: McpToolCallRequest, ctx: ExecutionContext): Promise<Result<McpToolCallResult, McpError>>;
}

export interface McpResourceReaderPort {
  read(uri: string, ctx: ExecutionContext): Promise<Result<McpResourcePayload, McpError>>;
}

export function buildContextEnvelope(
  chunks: readonly McpContextChunk[],
  budget: McpContextBudget,
  timestampMs: number
): Result<McpContextEnvelope, McpError> {
  const sorted = [...chunks].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return compareLex(a.id, b.id);
  });

  const kept: McpContextChunk[] = [];
  let totalChars = 0;
  let droppedCount = 0;

  for (const chunk of sorted) {
    if (kept.length >= budget.maxChunks) {
      if (!budget.truncateOverflow) {
        return err(createMcpError("MCP_CONTEXT_BUDGET_EXCEEDED", "Context chunk count exceeds budget."));
      }
      droppedCount += 1;
      continue;
    }
    const safeContent = chunk.redacted ? chunk.content : scanAndRedactString(chunk.content);
    const len = safeContent.length;
    if (totalChars + len > budget.maxTotalChars) {
      if (!budget.truncateOverflow) {
        return err(createMcpError("MCP_CONTEXT_BUDGET_EXCEEDED", "Context total characters exceeds budget."));
      }
      droppedCount += 1;
      continue;
    }
    kept.push({ ...chunk, content: safeContent, estimatedChars: len, redacted: true });
    totalChars += len;
  }

  return ok({
    schemaVersion: MCP_SCHEMA_VERSION,
    chunks: kept,
    totalChars,
    droppedCount,
    timestampMs
  });
}

export interface McpEngineOptions {
  readonly clock: ClockProvider;
  readonly toolInvoker: McpToolInvokerPort;
  readonly resourceReader?: McpResourceReaderPort;
  readonly tools?: ToolRegistry;
  readonly resources?: ResourceRegistry;
  readonly prompts?: PromptRegistry;
}

export class McpEngine {
  public readonly tools: ToolRegistry;
  public readonly resources: ResourceRegistry;
  public readonly prompts: PromptRegistry;
  private readonly clock: ClockProvider;
  private readonly toolInvoker: McpToolInvokerPort;
  private readonly resourceReader: McpResourceReaderPort | undefined;

  public constructor(options: McpEngineOptions) {
    this.clock = options.clock;
    this.toolInvoker = options.toolInvoker;
    this.resourceReader = options.resourceReader;
    this.tools = options.tools ?? new ToolRegistry();
    this.resources = options.resources ?? new ResourceRegistry();
    this.prompts = options.prompts ?? new PromptRegistry();
  }

  public async callTool(
    request: McpToolCallRequest,
    ctx: ExecutionContext
  ): Promise<Result<McpToolCallResult, McpError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createMcpError("MCP_ABORTED", active.error.message));
    const tool = this.tools.get(request.toolName);
    if (!tool) return err(createMcpError("MCP_NOT_FOUND", `Tool '${request.toolName}' not found.`));
    const valid = validateJsonAgainstSchema(request.arguments, tool.inputSchema);
    if (!valid.ok) return valid;
    return this.toolInvoker.invoke(request, ctx);
  }

  public async readResource(uri: string, ctx: ExecutionContext): Promise<Result<McpResourcePayload, McpError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createMcpError("MCP_ABORTED", active.error.message));
    if (!this.resourceReader) return err(createMcpError("MCP_RESOURCE_READ_FAILED", "No resource reader configured."));
    if (!this.resources.get(uri)) return err(createMcpError("MCP_NOT_FOUND", `Resource '${uri}' not registered.`));
    return this.resourceReader.read(uri, ctx);
  }

  public renderPrompt(name: string, args: Readonly<Record<string, unknown>>): Result<McpRenderedPrompt, McpError> {
    const tpl = this.prompts.get(name);
    if (!tpl) return err(createMcpError("MCP_NOT_FOUND", `Prompt '${name}' not found.`));
    for (const arg of tpl.arguments) {
      const val = args[arg.name];
      if (arg.required && (val === undefined || val === null)) {
        return err(createMcpError("MCP_PROMPT_RENDER_FAILED", `Missing required prompt argument '${arg.name}'.`));
      }
      if (val !== undefined && arg.schema) {
        const check = validateJsonAgainstSchema(val, arg.schema, `$.${arg.name}`);
        if (!check.ok) return check;
      }
    }
    const messages = tpl.messages.map((m) => ({
      role: m.role,
      content: m.content.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => {
        const v = args[key];
        return v === undefined || v === null ? "" : String(v);
      })
    }));
    return ok({
      schemaVersion: MCP_SCHEMA_VERSION,
      name: tpl.name,
      messages,
      timestampMs: this.clock.nowMs()
    });
  }
}
