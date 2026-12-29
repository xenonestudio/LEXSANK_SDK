// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError } from "@lexsank/core-kernel";

export type SafetySeverity = "low" | "medium" | "high" | "critical";
export type SafetyDecision = "allow" | "warn" | "block" | "halt";

export type SafetyErrorCode =
  | "SAFETY_ABORTED"
  | "SAFETY_BUDGET_EXCEEDED"
  | "SAFETY_UNSAFE_KEY"
  | "SAFETY_CIRCULAR_INPUT"
  | "SAFETY_KILL_SWITCH_ACTIVE"
  | "SAFETY_RULE_ERROR"
  | "SAFETY_INVALID_ARGUMENT";

export class SafetyError extends KernelError {
  public constructor(
    code: SafetyErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
  }
}

export interface SafetyViolation {
  readonly ruleId: string;
  readonly severity: SafetySeverity;
  readonly message: string;
  readonly detectedAtIso: string;
  readonly context?: Record<string, unknown>;
}

export interface SafetyReport {
  readonly decision: SafetyDecision;
  readonly allowed: boolean;
  readonly violations: readonly SafetyViolation[];
  readonly evaluatedAtIso: string;
}

export interface SafetyBudget {
  readonly maxDepth: number;
  readonly maxItems: number;
  readonly maxStringLength: number;
  readonly maxEstimatedBytes: number;
}

export const DEFAULT_SAFETY_BUDGET: SafetyBudget = Object.freeze({
  maxDepth: 32,
  maxItems: 10_000,
  maxStringLength: 65_536,
  maxEstimatedBytes: 1_048_576
});
