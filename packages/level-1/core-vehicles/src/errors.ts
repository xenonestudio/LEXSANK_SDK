// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type VehicleErrorCode =
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ALREADY_EXISTS"
  | "SOCKET_NOT_FOUND"
  | "SOCKET_OCCUPIED"
  | "MOUNT_CYCLE_DETECTED"
  | "SCALE_MISMATCH"
  | "INVALID_INPUT_FRAME"
  | "SIMULATION_TICK_REGRESSION"
  | "CONTEXT_ABORTED"
  | "DIGEST_MISMATCH";

export interface VehicleError {
  readonly code: VehicleErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createVehicleError(
  code: VehicleErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>
): VehicleError {
  const safeMessage = scanAndRedactString(message);
  return details !== undefined
    ? { code, message: safeMessage, details }
    : { code, message: safeMessage };
}
