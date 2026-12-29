// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type HardwareErrorCode =
  | "HW_PROBE_UNAVAILABLE"
  | "HW_PROBE_TIMEOUT"
  | "HW_INVALID_INVENTORY"
  | "HW_CAPABILITY_MISSING"
  | "HW_ACCELERATOR_NOT_FOUND"
  | "HW_PERIPHERAL_NOT_FOUND"
  | "HW_GOVERNANCE_DENIED"
  | "HW_THERMAL_THROTTLE"
  | "HW_QUOTA_EXCEEDED"
  | "HW_LEASE_CONFLICT"
  | "HW_ABORTED";

export class HardwareError extends KernelError {
  public readonly hardwareCode: HardwareErrorCode;
  public readonly recoverable: boolean;

  public constructor(
    code: HardwareErrorCode,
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
      statusCode: options?.statusCode ?? 400,
      ...(options?.details ? { details: options.details } : {})
    });
    this.name = "HardwareError";
    this.hardwareCode = code;
    this.recoverable = options?.recoverable ?? false;
  }
}
