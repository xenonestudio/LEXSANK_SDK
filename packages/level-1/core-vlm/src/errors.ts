// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject } from "@lexsank/core-canonical";

export type VlmErrorCode =
  | "VLM_INVALID_PROMPT"
  | "VLM_INVALID_IMAGE"
  | "VLM_INVALID_BBOX"
  | "VLM_UNSUPPORTED_TASK"
  | "VLM_CAPABILITY_MISSING"
  | "VLM_BUDGET_EXCEEDED"
  | "VLM_THERMAL_THROTTLED"
  | "VLM_INTEGRITY_MISMATCH"
  | "VLM_MODEL_LOAD_FAILED"
  | "VLM_INFERENCE_FAILED"
  | "VLM_STREAM_ORDER_VIOLATION"
  | "VLM_ABORTED"
  | "VLM_DISPOSED";

export interface VlmError {
  readonly code: VlmErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createVlmError(
  code: VlmErrorCode,
  message: string,
  options?: {
    readonly retryable?: boolean;
    readonly details?: Readonly<Record<string, unknown>>;
  }
): VlmError {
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
