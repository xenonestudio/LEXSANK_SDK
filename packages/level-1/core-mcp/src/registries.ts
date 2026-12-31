// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { compareLex } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createMcpError, type McpError } from "./errors.js";
import type { McpPromptTemplate, McpResourceDescriptor, McpToolDescriptor } from "./types.js";

const TOOL_NAME_RE = /^[a-z][a-z0-9._-]{1,63}$/;

export class ToolRegistry {
  private readonly tools = new Map<string, McpToolDescriptor>();

  public register(tool: McpToolDescriptor): Result<void, McpError> {
    if (!TOOL_NAME_RE.test(tool.name)) {
      return err(createMcpError("MCP_INVALID_SCHEMA", `Invalid tool name: ${tool.name}`));
    }
    if (this.tools.has(tool.name)) {
      return err(createMcpError("MCP_DUPLICATE_ENTRY", `Tool '${tool.name}' already registered.`));
    }
    this.tools.set(tool.name, Object.freeze({ ...tool }));
    return ok(undefined);
  }

  public get(name: string): McpToolDescriptor | undefined {
    return this.tools.get(name);
  }

  public list(): readonly McpToolDescriptor[] {
    return [...this.tools.values()].sort((a, b) => compareLex(a.name, b.name));
  }
}

export class ResourceRegistry {
  private readonly resources = new Map<string, McpResourceDescriptor>();

  public register(resource: McpResourceDescriptor): Result<void, McpError> {
    if (!resource.uri.trim()) {
      return err(createMcpError("MCP_INVALID_SCHEMA", "Resource URI must be non-empty."));
    }
    if (this.resources.has(resource.uri)) {
      return err(createMcpError("MCP_DUPLICATE_ENTRY", `Resource '${resource.uri}' already registered.`));
    }
    this.resources.set(resource.uri, Object.freeze({ ...resource }));
    return ok(undefined);
  }

  public get(uri: string): McpResourceDescriptor | undefined {
    return this.resources.get(uri);
  }

  public list(): readonly McpResourceDescriptor[] {
    return [...this.resources.values()].sort((a, b) => compareLex(a.uri, b.uri));
  }
}

export class PromptRegistry {
  private readonly prompts = new Map<string, McpPromptTemplate>();

  public register(prompt: McpPromptTemplate): Result<void, McpError> {
    if (!prompt.name.trim()) {
      return err(createMcpError("MCP_INVALID_SCHEMA", "Prompt name must be non-empty."));
    }
    if (this.prompts.has(prompt.name)) {
      return err(createMcpError("MCP_DUPLICATE_ENTRY", `Prompt '${prompt.name}' already registered.`));
    }
    this.prompts.set(prompt.name, Object.freeze({ ...prompt }));
    return ok(undefined);
  }

  public get(name: string): McpPromptTemplate | undefined {
    return this.prompts.get(name);
  }

  public list(): readonly McpPromptTemplate[] {
    return [...this.prompts.values()].sort((a, b) => compareLex(a.name, b.name));
  }
}
