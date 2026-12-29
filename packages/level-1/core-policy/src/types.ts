// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export type PolicyEffect = "allow" | "deny";
export type PolicyDecisionOutcome = "allow" | "deny" | "indeterminate";
export type CombiningAlgorithm = "deny-overrides" | "allow-overrides" | "first-applicable";

export type SymbolicValue =
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | { readonly kind: "symbol"; readonly name: string }
  | { readonly kind: "set"; readonly values: readonly (string | number | boolean)[] };

export type PolicyOperand = PolicyExpr | SymbolicValue;

export type PolicyExpr =
  | { readonly op: "const"; readonly value: boolean }
  | { readonly op: "var"; readonly path: readonly string[] }
  | {
      readonly op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "matches";
      readonly left: PolicyOperand;
      readonly right: PolicyOperand;
    }
  | { readonly op: "not"; readonly expr: PolicyExpr }
  | { readonly op: "and" | "or"; readonly exprs: readonly PolicyExpr[] };

export interface PolicyObligation {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}

export interface PolicyRule {
  readonly id: string;
  readonly description?: string;
  readonly effect: PolicyEffect;
  readonly priority: number;
  readonly condition: PolicyExpr;
  readonly obligations?: readonly PolicyObligation[];
}

export interface PolicySandboxLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxSteps: number;
  readonly maxRulesEvaluated: number;
  readonly timeoutMs: number;
}

export const DEFAULT_POLICY_SANDBOX: PolicySandboxLimits = {
  maxDepth: 32,
  maxNodes: 2_048,
  maxSteps: 10_000,
  maxRulesEvaluated: 500,
  timeoutMs: 50
};

export interface CompiledPolicyIR {
  readonly policyId: string;
  readonly version: string;
  readonly algorithm: CombiningAlgorithm;
  readonly rules: readonly PolicyRule[];
  readonly digestHex: string;
  readonly compiledAt: string;
}

export interface PolicyEvaluationResult {
  readonly outcome: PolicyDecisionOutcome;
  readonly policyId: string;
  readonly policyDigestHex: string;
  readonly matchedRuleIds: readonly string[];
  readonly obligations: readonly PolicyObligation[];
  readonly residualCondition?: PolicyExpr;
  readonly stepsUsed: number;
  readonly evaluatedAt: string;
}

export interface PolicyCompileOptions {
  readonly algorithm?: CombiningAlgorithm;
  readonly sandbox?: Partial<PolicySandboxLimits>;
  readonly clock: ClockProvider;
  readonly context?: ExecutionContext;
}

export interface PolicyEvaluateOptions {
  readonly sandbox?: Partial<PolicySandboxLimits>;
  readonly unknownPaths?: readonly string[];
  readonly clock: ClockProvider;
  readonly context?: ExecutionContext;
}
