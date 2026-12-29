// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { PolicyError } from "./errors.js";
import { isForbiddenKey, resolveSandboxLimits } from "./sandbox.js";
import type {
  CompiledPolicyIR,
  PolicyDecisionOutcome,
  PolicyEvaluateOptions,
  PolicyEvaluationResult,
  PolicyExpr,
  PolicyObligation,
  PolicyOperand
} from "./types.js";

const UNKNOWN = Symbol("UNKNOWN");
type EvalAtom = unknown | typeof UNKNOWN;

interface EvalState {
  steps: number;
  readonly maxSteps: number;
  readonly unknownPaths: ReadonlySet<string>;
  readonly signal: AbortSignal | undefined;
}

function lookupPath(facts: Readonly<Record<string, unknown>>, path: readonly string[]): unknown {
  let current: unknown = facts;
  for (const seg of path) {
    if (isForbiddenKey(seg)) return undefined;
    if (current === null || typeof current !== "object") return undefined;
    if (!Object.hasOwn(current as object, seg)) return undefined;
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}

function resolveOperand(
  operand: PolicyOperand,
  facts: Readonly<Record<string, unknown>>,
  state: EvalState
): Result<EvalAtom, PolicyError> {
  if ("kind" in operand) {
    if (operand.kind === "literal") return ok(operand.value);
    if (operand.kind === "set") return ok(operand.values);
    return ok(UNKNOWN);
  }
  return evalExprValue(operand, facts, state);
}

function evalExprValue(
  expr: PolicyExpr,
  facts: Readonly<Record<string, unknown>>,
  state: EvalState
): Result<EvalAtom, PolicyError> {
  if (state.signal?.aborted) {
    return err(new PolicyError("ABORTED", "Policy evaluation aborted", { statusCode: 499 }));
  }
  state.steps += 1;
  if (state.steps > state.maxSteps) {
    return err(new PolicyError("BUDGET_EXCEEDED", `Exceeded maxSteps (${state.maxSteps})`));
  }

  switch (expr.op) {
    case "const":
      return ok(expr.value);
    case "var": {
      const joined = expr.path.join(".");
      if (state.unknownPaths.has(joined)) return ok(UNKNOWN);
      return ok(lookupPath(facts, expr.path));
    }
    case "not": {
      const inner = evalExprValue(expr.expr, facts, state);
      if (!inner.ok) return inner;
      if (inner.value === UNKNOWN) return ok(UNKNOWN);
      return ok(!Boolean(inner.value));
    }
    case "and": {
      let hasUnknown = false;
      for (const child of expr.exprs) {
        const res = evalExprValue(child, facts, state);
        if (!res.ok) return res;
        if (res.value === false) return ok(false);
        if (res.value === UNKNOWN) hasUnknown = true;
      }
      return ok(hasUnknown ? UNKNOWN : true);
    }
    case "or": {
      let hasUnknown = false;
      for (const child of expr.exprs) {
        const res = evalExprValue(child, facts, state);
        if (!res.ok) return res;
        if (res.value === true) return ok(true);
        if (res.value === UNKNOWN) hasUnknown = true;
      }
      return ok(hasUnknown ? UNKNOWN : false);
    }
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
    case "in":
    case "matches": {
      const lRes = resolveOperand(expr.left, facts, state);
      if (!lRes.ok) return lRes;
      const rRes = resolveOperand(expr.right, facts, state);
      if (!rRes.ok) return rRes;
      const l = lRes.value;
      const r = rRes.value;
      if (l === UNKNOWN || r === UNKNOWN) return ok(UNKNOWN);
      if (expr.op === "eq") return ok(l === r);
      if (expr.op === "neq") return ok(l !== r);
      if (expr.op === "gt") return ok(typeof l === "number" && typeof r === "number" && l > r);
      if (expr.op === "gte") return ok(typeof l === "number" && typeof r === "number" && l >= r);
      if (expr.op === "lt") return ok(typeof l === "number" && typeof r === "number" && l < r);
      if (expr.op === "lte") return ok(typeof l === "number" && typeof r === "number" && l <= r);
      if (expr.op === "in") return ok(Array.isArray(r) && r.includes(l));
      return ok(typeof l === "string" && typeof r === "string" && matchesPattern(r, l, ":"));
    }
  }
}

export function evaluatePolicy(
  compiled: CompiledPolicyIR,
  facts: Readonly<Record<string, unknown>>,
  options: PolicyEvaluateOptions
): Result<PolicyEvaluationResult, PolicyError> {
  const limits = resolveSandboxLimits(options.sandbox);
  const state: EvalState = {
    steps: 0,
    maxSteps: limits.maxSteps,
    unknownPaths: new Set(options.unknownPaths ?? []),
    signal: options.context?.signal
  };

  if (compiled.rules.length > limits.maxRulesEvaluated) {
    return err(
      new PolicyError("BUDGET_EXCEEDED", `Rule count exceeds maxRulesEvaluated (${limits.maxRulesEvaluated})`)
    );
  }

  const matchedAllow: string[] = [];
  const matchedDeny: string[] = [];
  const obligations: PolicyObligation[] = [];
  const residualExprs: PolicyExpr[] = [];

  for (const rule of compiled.rules) {
    const res = evalExprValue(rule.condition, facts, state);
    if (!res.ok) return res;

    if (res.value === UNKNOWN) {
      residualExprs.push(rule.condition);
      continue;
    }
    if (res.value !== true) continue;

    if (rule.obligations) {
      for (const ob of rule.obligations) obligations.push(ob);
    }

    if (compiled.algorithm === "first-applicable") {
      return ok({
        outcome: rule.effect,
        policyId: compiled.policyId,
        policyDigestHex: compiled.digestHex,
        matchedRuleIds: [rule.id],
        obligations,
        stepsUsed: state.steps,
        evaluatedAt: options.clock.nowIso()
      });
    }

    if (rule.effect === "deny") matchedDeny.push(rule.id);
    else matchedAllow.push(rule.id);
  }

  let outcome: PolicyDecisionOutcome = "deny";
  let matchedRuleIds: readonly string[] = [];

  if (compiled.algorithm === "deny-overrides") {
    if (matchedDeny.length > 0) {
      outcome = "deny";
      matchedRuleIds = matchedDeny;
    } else if (matchedAllow.length > 0) {
      outcome = "allow";
      matchedRuleIds = matchedAllow;
    } else if (residualExprs.length > 0) {
      outcome = "indeterminate";
    }
  } else {
    // allow-overrides
    if (matchedAllow.length > 0) {
      outcome = "allow";
      matchedRuleIds = matchedAllow;
    } else if (matchedDeny.length > 0) {
      outcome = "deny";
      matchedRuleIds = matchedDeny;
    } else if (residualExprs.length > 0) {
      outcome = "indeterminate";
    }
  }

  const residualCondition: PolicyExpr | undefined =
    residualExprs.length === 1
      ? residualExprs[0]
      : residualExprs.length > 1
        ? { op: "and", exprs: residualExprs }
        : undefined;

  return ok({
    outcome,
    policyId: compiled.policyId,
    policyDigestHex: compiled.digestHex,
    matchedRuleIds,
    obligations,
    ...(residualCondition !== undefined ? { residualCondition } : {}),
    stepsUsed: state.steps,
    evaluatedAt: options.clock.nowIso()
  });
}
