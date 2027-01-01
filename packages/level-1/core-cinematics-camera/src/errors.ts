// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type CinematicsErrorCode =
  | "CINEMATICS_INVALID_SCHEMA"
  | "CINEMATICS_LIMIT_EXCEEDED"
  | "CINEMATICS_NON_MONOTONIC_KEYFRAMES"
  | "CINEMATICS_OVERLAPPING_CUT"
  | "CINEMATICS_INVALID_STATE_TRANSITION"
  | "CINEMATICS_DIGEST_MISMATCH"
  | "CINEMATICS_ABORTED"
  | "CINEMATICS_PORT_FAILURE";

export interface CinematicsError {
  readonly code: CinematicsErrorCode;
  readonly message: string;
}

export function createCinematicsError(code: CinematicsErrorCode, message: string): CinematicsError {
  return { code, message: scanAndRedactString(message) };
}
