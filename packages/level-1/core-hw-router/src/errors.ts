// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { redactObject } from "@lexsank/core-canonical";

export type RoutingErrorCode =
  | "RT_NO_COMPATIBLE_BACKEND"
  | "RT_MEMORY_EXHAUSTED"
  | "RT_THERMAL_LOCKOUT"
  | "RT_BACKEND_FAULT"
  | "RT_CIRCUIT_OPEN"
  | "RT_TIMEOUT"
  | "RT_UNSUPPORTED_OP"
  | "RT_FALLBACK_EXHAUSTED"
  | "RT_ABORTED";

export interface RoutingError {
  readonly code: RoutingErrorCode;
  readonly message: string;
  readonly recoverable: boolean;
  readonly backendId?: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createRoutingError(
  code: RoutingErrorCode,
  message: string,
  options?: {
    readonly recoverable?: boolean;
    readonly backendId?: string;
    readonly details?: Readonly<Record<string, unknown>>;
  }
): RoutingError {
  const defaultRecoverable =
    code === "RT_MEMORY_EXHAUSTED" ||
    code === "RT_THERMAL_LOCKOUT" ||
    code === "RT_BACKEND_FAULT" ||
    code === "RT_CIRCUIT_OPEN" ||
    code === "RT_TIMEOUT";

  return {
    code,
    message,
    recoverable: options?.recoverable ?? defaultRecoverable,
    ...(options?.backendId !== undefined ? { backendId: options.backendId } : {}),
    ...(options?.details !== undefined
      ? { details: redactObject(options.details as Record<string, unknown>) }
      : {})
  };
}
