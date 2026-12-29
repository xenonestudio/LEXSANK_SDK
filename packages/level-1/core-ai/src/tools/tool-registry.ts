// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import type { ToolDefinition } from "../contracts.js";
import { AiError } from "../errors.js";

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly allowPatterns = new PatternIndex<boolean>(":");

  public register(tool: ToolDefinition): Result<void, AiError> {
    if (!tool.name.trim()) {
      return err(new AiError("AI_INVALID_INPUT", "Tool name must not be empty", { statusCode: 400 }));
    }
    this.tools.set(tool.name, tool);
    this.allowPatterns.add(tool.name, true);
    return ok(undefined);
  }

  public get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  public list(): readonly ToolDefinition[] {
    return [...this.tools.values()];
  }

  public isAllowed(name: string, allowlist?: readonly string[]): boolean {
    if (!this.tools.has(name)) return false;
    if (!allowlist || allowlist.length === 0) return true;
    const idx = new PatternIndex<boolean>(":");
    for (const pat of allowlist) {
      idx.add(pat, true);
    }
    return idx.match(name).length > 0;
  }
}
