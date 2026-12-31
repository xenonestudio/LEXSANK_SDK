// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject } from "@lexsank/core-canonical";

export type AsrErrorCode =
  | "ASR_ABORTED"
  | "ASR_INVALID_STATE"
  | "ASR_INVALID_AUDIO"
  | "ASR_INVALID_SCHEMA"
  | "ASR_UNSUPPORTED_FEATURE"
  | "ASR_UNSUPPORTED_SCHEMA_VERSION"
  | "ASR_MODEL_NOT_LOADED"
  | "ASR_MODEL_INTEGRITY_FAILED"
  | "ASR_VAD_FAILURE"
  | "ASR_LID_FAILURE"
  | "ASR_BACKEND_FAILURE"
  | "ASR_LIMIT_EXCEEDED"
  | "ASR_PROTOTYPE_POLLUTION_BLOCKED";

export interface AsrError {
  readonly code: AsrErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createAsrError(
  code: AsrErrorCode,
  message: string,
  options?: {
    readonly retryable?: boolean;
    readonly details?: Readonly<Record<string, unknown>>;
  }
): AsrError {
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
