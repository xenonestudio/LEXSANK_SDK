// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type OptErrorCode =
  | "OPT_INVALID_BUDGET"
  | "OPT_OUT_OF_MEMORY"
  | "OPT_POOL_EXHAUSTED"
  | "OPT_FRAGMENTATION_CRITICAL"
  | "OPT_STACK_GUARD_TRIGGERED"
  | "OPT_COMPRESSION_UNAVAILABLE"
  | "OPT_GC_TIMEOUT"
  | "OPT_UNSUPPORTED_PROFILE"
  | "OPT_ABORTED";

export class OptError extends KernelError {
  public readonly optCode: OptErrorCode;
  public readonly recoverable: boolean;

  public constructor(
    code: OptErrorCode,
    message: string,
    options?: {
      readonly recoverable?: boolean;
      readonly statusCode?: number;
      readonly details?: Record<string, unknown>;
    }
  ) {
    super({
      code,
      message,
      statusCode: options?.statusCode ?? 503,
      ...(options?.details ? { details: options.details } : {})
    });
    this.name = "OptError";
    this.optCode = code;
    this.recoverable = options?.recoverable ?? true;
  }
}
