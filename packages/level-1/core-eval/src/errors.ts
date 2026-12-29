// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type EvalErrorCode =
  | "PARSE_ERROR"
  | "FORBIDDEN_IDENTIFIER"
  | "UNKNOWN_FUNCTION"
  | "INVALID_OPERAND"
  | "DIVISION_BY_ZERO"
  | "BUDGET_EXCEEDED"
  | "PAYLOAD_TOO_LARGE"
  | "ABORTED";

export class EvalError extends KernelError {
  public readonly evalCode: EvalErrorCode;

  public constructor(code: EvalErrorCode, message: string, statusCode = 400) {
    super({ code, message, statusCode });
    this.name = "EvalError";
    this.evalCode = code;
  }
}
