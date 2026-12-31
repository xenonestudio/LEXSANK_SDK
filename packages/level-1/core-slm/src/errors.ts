// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject } from "@lexsank/core-canonical";

export type SlmErrorCode =
  | "SLM_ABORTED"
  | "SLM_INVALID_STATE"
  | "SLM_INVALID_PROMPT"
  | "SLM_INVALID_SCHEMA"
  | "SLM_UNSUPPORTED_MODEL_FAMILY"
  | "SLM_UNSUPPORTED_FEATURE"
  | "SLM_UNSUPPORTED_SCHEMA_VERSION"
  | "SLM_CONTEXT_LENGTH_EXCEEDED"
  | "SLM_MODEL_NOT_LOADED"
  | "SLM_MODEL_INTEGRITY_FAILED"
  | "SLM_TOKENIZER_FAILURE"
  | "SLM_RESOURCE_EXHAUSTED"
  | "SLM_THERMAL_THROTTLE_ABORT"
  | "SLM_BACKEND_FAILURE"
  | "SLM_LIMIT_EXCEEDED"
  | "SLM_PROTOTYPE_POLLUTION_BLOCKED";

export interface SlmError {
  readonly code: SlmErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createSlmError(
  code: SlmErrorCode,
  message: string,
  options?: {
    readonly retryable?: boolean;
    readonly details?: Readonly<Record<string, unknown>>;
  }
): SlmError {
  const sanitizedDetails = options?.details
    ? (redactObject(options.details as Record<string, unknown>) as Readonly<Record<string, unknown>>)
    : undefined;
  return {
    code,
    message,
    retryable: options?.retryable ?? false,
    ...(sanitizedDetails ? { details: sanitizedDetails } : {})
  };
}
