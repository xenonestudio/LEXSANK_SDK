// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { PolicyError } from "./errors.js";
import {
  DEFAULT_POLICY_SANDBOX,
  type PolicyExpr,
  type PolicyOperand,
  type PolicySandboxLimits
} from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(key);
}

export function resolveSandboxLimits(partial?: Partial<PolicySandboxLimits>): PolicySandboxLimits {
  return {
    maxDepth: partial?.maxDepth ?? DEFAULT_POLICY_SANDBOX.maxDepth,
    maxNodes: partial?.maxNodes ?? DEFAULT_POLICY_SANDBOX.maxNodes,
    maxSteps: partial?.maxSteps ?? DEFAULT_POLICY_SANDBOX.maxSteps,
    maxRulesEvaluated: partial?.maxRulesEvaluated ?? DEFAULT_POLICY_SANDBOX.maxRulesEvaluated,
    timeoutMs: partial?.timeoutMs ?? DEFAULT_POLICY_SANDBOX.timeoutMs
  };
}

function isExpr(operand: PolicyOperand): operand is PolicyExpr {
  return "op" in operand;
}

export function validateExprSafety(
  expr: PolicyExpr,
  limits: PolicySandboxLimits,
  ruleId: string,
  state: { nodes: number } = { nodes: 0 },
  depth = 0
): Result<void, PolicyError> {
  if (depth > limits.maxDepth) {
    return err(
      new PolicyError("BUDGET_EXCEEDED", `Policy AST exceeded maxDepth (${limits.maxDepth})`, { ruleId })
    );
  }
  state.nodes += 1;
  if (state.nodes > limits.maxNodes) {
    return err(
      new PolicyError("BUDGET_EXCEEDED", `Policy AST exceeded maxNodes (${limits.maxNodes})`, { ruleId })
    );
  }

  switch (expr.op) {
    case "const":
      return ok(undefined);
    case "var": {
      for (const seg of expr.path) {
        if (isForbiddenKey(seg)) {
          return err(
            new PolicyError("FORBIDDEN_KEY", `Forbidden variable path segment: ${seg}`, {
              ruleId,
              path: expr.path
            })
          );
        }
      }
      return ok(undefined);
    }
    case "not":
      return validateExprSafety(expr.expr, limits, ruleId, state, depth + 1);
    case "and":
    case "or": {
      for (const child of expr.exprs) {
        const res = validateExprSafety(child, limits, ruleId, state, depth + 1);
        if (!res.ok) return res;
      }
      return ok(undefined);
    }
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
    case "in":
    case "matches": {
      if (isExpr(expr.left)) {
        const l = validateExprSafety(expr.left, limits, ruleId, state, depth + 1);
        if (!l.ok) return l;
      }
      if (isExpr(expr.right)) {
        const r = validateExprSafety(expr.right, limits, ruleId, state, depth + 1);
        if (!r.ok) return r;
      }
      return ok(undefined);
    }
  }
}
