// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { AiError } from "../errors.js";

export interface PromptTemplate {
  readonly id: string;
  readonly version: string;
  readonly systemInstruction: string;
  readonly userTemplate: string;
  readonly requiredVariables: readonly string[];
  readonly maxChars?: number;
}

export interface RenderedPrompt {
  readonly id: string;
  readonly version: string;
  readonly templateHash: string;
  readonly systemInstruction: string;
  readonly userContent: string;
}

const PLACEHOLDER_REGEX = /\{\{([a-zA-Z0-9_.-]+)\}\}/g;

export class PromptRegistry {
  private readonly maxTemplates: number;
  private readonly templates = new Map<string, PromptTemplate>();

  public constructor(options?: { readonly maxTemplates?: number }) {
    this.maxTemplates = Math.max(1, options?.maxTemplates ?? 256);
  }

  private keyOf(id: string, version: string): string {
    return `${id}@${version}`;
  }

  public register(template: PromptTemplate): Result<void, AiError> {
    if (!template.id.trim() || !template.version.trim()) {
      return err(new AiError("AI_INVALID_INPUT", "Prompt id and version are required", { statusCode: 400 }));
    }
    const key = this.keyOf(template.id, template.version);
    if (!this.templates.has(key) && this.templates.size >= this.maxTemplates) {
      return err(new AiError("AI_INVALID_INPUT", `PromptRegistry capacity (${this.maxTemplates}) reached`, { statusCode: 429 }));
    }
    this.templates.set(key, {
      ...template,
      requiredVariables: [...template.requiredVariables]
    });
    return ok(undefined);
  }

  public async render(
    id: string,
    version: string,
    variables: Readonly<Record<string, string>>
  ): Promise<Result<RenderedPrompt, AiError>> {
    const template = this.templates.get(this.keyOf(id, version));
    if (!template) {
      return err(new AiError("AI_PROMPT_NOT_FOUND", `Prompt ${id}@${version} not found`, { statusCode: 404 }));
    }

    const requiredSet = new Set(template.requiredVariables);
    for (const req of requiredSet) {
      if (!Object.hasOwn(variables, req)) {
        return err(
          new AiError("AI_PROMPT_RENDER_FAILED", `Missing required prompt variable: ${req}`, { statusCode: 400 })
        );
      }
    }
    for (const provided of Object.keys(variables)) {
      if (provided === "__proto__" || provided === "constructor" || provided === "prototype") {
        return err(new AiError("AI_PROMPT_RENDER_FAILED", "Forbidden variable name", { statusCode: 400 }));
      }
      if (!requiredSet.has(provided)) {
        return err(
          new AiError("AI_PROMPT_RENDER_FAILED", `Undeclared prompt variable: ${provided}`, { statusCode: 400 })
        );
      }
    }

    // Single-pass substitution prevents recursive placeholder expansion (prompt injection hardening)
    let unknownPlaceholder: string | undefined;
    let rendered = template.userTemplate.replace(PLACEHOLDER_REGEX, (_match, name: string) => {
      if (!requiredSet.has(name)) {
        unknownPlaceholder = name;
        return "";
      }
      return variables[name] ?? "";
    });

    if (unknownPlaceholder !== undefined) {
      return err(
        new AiError("AI_PROMPT_RENDER_FAILED", `Undeclared placeholder in template: ${unknownPlaceholder}`, {
          statusCode: 400
        })
      );
    }

    if (template.maxChars !== undefined && rendered.length > template.maxChars) {
      rendered = rendered.slice(0, Math.max(0, template.maxChars));
    }

    const templateHash = await digestHex(
      "SHA-256",
      canonicalJson({
        id: template.id,
        version: template.version,
        systemInstruction: template.systemInstruction,
        userTemplate: template.userTemplate,
        requiredVariables: [...requiredSet].sort()
      })
    );

    return ok({
      id: template.id,
      version: template.version,
      templateHash,
      systemInstruction: template.systemInstruction,
      userContent: rendered
    });
  }
}
