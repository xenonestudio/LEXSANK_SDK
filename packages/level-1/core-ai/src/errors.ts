// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type AiErrorCode =
  | "AI_INVALID_INPUT"
  | "AI_ABORTED"
  | "AI_TIMEOUT"
  | "AI_RATE_LIMITED"
  | "AI_PROVIDER_UNAVAILABLE"
  | "AI_NO_ELIGIBLE_MODEL"
  | "AI_PROMPT_NOT_FOUND"
  | "AI_PROMPT_RENDER_FAILED"
  | "AI_STREAM_OVERFLOW"
  | "AI_TOOL_NOT_FOUND"
  | "AI_TOOL_DENIED"
  | "AI_TOOL_VALIDATION_FAILED"
  | "AI_TOOL_LIMIT_EXCEEDED"
  | "AI_TOOL_EXECUTION_FAILED";

export class AiError extends KernelError {
  public readonly aiCode: AiErrorCode;
  public readonly retryable: boolean;

  public constructor(
    code: AiErrorCode,
    message: string,
    options?: {
      readonly statusCode?: number;
      readonly retryable?: boolean;
      readonly details?: Record<string, unknown>;
    }
  ) {
    super({
      code,
      message,
      statusCode: options?.statusCode ?? 500,
      ...(options?.details !== undefined ? { details: options.details } : {})
    });
    this.name = "AiError";
    this.aiCode = code;
    this.retryable = options?.retryable ?? false;
  }
}
