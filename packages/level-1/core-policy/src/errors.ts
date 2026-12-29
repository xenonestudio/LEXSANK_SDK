// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type PolicyErrorCode =
  | "PARSE_ERROR"
  | "INVALID_POLICY"
  | "CONFLICTING_RULE"
  | "FORBIDDEN_KEY"
  | "SANDBOX_VIOLATION"
  | "BUDGET_EXCEEDED"
  | "TIMEOUT_EXCEEDED"
  | "ABORTED";

export class PolicyError extends KernelError {
  public readonly policyCode: PolicyErrorCode;
  public readonly ruleId?: string;
  public readonly path?: readonly string[];

  public constructor(
    code: PolicyErrorCode,
    message: string,
    options?: {
      readonly ruleId?: string;
      readonly path?: readonly string[];
      readonly statusCode?: number;
    }
  ) {
    super({ code, message, statusCode: options?.statusCode ?? 400 });
    this.name = "PolicyError";
    this.policyCode = code;
    if (options?.ruleId !== undefined) this.ruleId = options.ruleId;
    if (options?.path !== undefined) this.path = options.path;
  }
}
