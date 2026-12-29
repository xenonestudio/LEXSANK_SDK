// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type StoreErrorCode =
  | "VERSION_CONFLICT"
  | "RECORD_NOT_FOUND"
  | "RECORD_TOO_LARGE"
  | "BATCH_LIMIT_EXCEEDED"
  | "INDEX_NOT_FOUND"
  | "INVALID_ARGUMENT"
  | "ABORTED"
  | "TX_FAILED";

export class StoreError extends KernelError {
  public readonly storeCode: StoreErrorCode;

  public constructor(code: StoreErrorCode, message: string, statusCode = 400) {
    super({ code, message, statusCode });
    this.name = "StoreError";
    this.storeCode = code;
  }
}
