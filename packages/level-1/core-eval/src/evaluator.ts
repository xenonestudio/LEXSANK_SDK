// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { EvalError } from "./errors.js";
import { parseExpression } from "./parser.js";
import { resolveEvalBounds, type EvalAstNode, type EvalFn, type EvalOptions, type EvalValue } from "./types.js";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const BUILTIN_FUNCTIONS: Readonly<Record<string, EvalFn>> = {
  round2: (a) => (typeof a === "number" ? ok(round2(a)) : err(new EvalError("INVALID_OPERAND", "round2 expects number"))),
  abs: (a) => (typeof a === "number" ? ok(Math.abs(a)) : err(new EvalError("INVALID_OPERAND", "abs expects number"))),
  min: (...args) => {
    const nums = args.filter((x): x is number => typeof x === "number");
    return nums.length === args.length && nums.length > 0
      ? ok(Math.min(...nums))
      : err(new EvalError("INVALID_OPERAND", "min expects numbers"));
  },
  max: (...args) => {
    const nums = args.filter((x): x is number => typeof x === "number");
    return nums.length === args.length && nums.length > 0
      ? ok(Math.max(...nums))
      : err(new EvalError("INVALID_OPERAND", "max expects numbers"));
  },
  iva16: (amount) =>
    typeof amount === "number" && Number.isFinite(amount)
      ? ok(round2(amount * 1.16))
      : err(new EvalError("INVALID_OPERAND", "iva16 expects finite number")),
  toBcv: (usd, rate) =>
    typeof usd === "number" && typeof rate === "number" && Number.isFinite(usd) && Number.isFinite(rate)
      ? ok(round2(usd * rate))
      : err(new EvalError("INVALID_OPERAND", "toBcv expects (usd, rate) numbers"))
};

function lookupIdent(scope: Readonly<Record<string, unknown>>, path: readonly string[]): EvalValue {
  let curr: unknown = scope;
  for (const seg of path) {
    if (curr === null || typeof curr !== "object" || !Object.hasOwn(curr as object, seg)) {
      return null;
    }
    curr = (curr as Record<string, unknown>)[seg];
  }
  return curr as EvalValue;
}

interface ExecState {
  steps: number;
  readonly maxSteps: number;
  readonly signal: AbortSignal | undefined;
  readonly functions: Readonly<Record<string, EvalFn>>;
}

function evalNode(
  node: EvalAstNode,
  scope: Readonly<Record<string, unknown>>,
  state: ExecState
): Result<EvalValue, EvalError> {
  if (state.signal?.aborted) {
    return err(new EvalError("ABORTED", "Expression evaluation aborted", 499));
  }
  state.steps += 1;
  if (state.steps > state.maxSteps) {
    return err(new EvalError("BUDGET_EXCEEDED", `Exceeded maxSteps (${state.maxSteps})`));
  }

  switch (node.kind) {
    case "literal":
      return ok(node.value);
    case "ident": {
      const val = lookupIdent(scope, node.path);
      if (typeof val === "number" && !Number.isFinite(val)) {
        return err(new EvalError("INVALID_OPERAND", "Non-finite numeric value in context"));
      }
      return ok(val);
    }
    case "unary": {
      const v = evalNode(node.operand, scope, state);
      if (!v.ok) return v;
      if (node.op === "!") return ok(!Boolean(v.value));
      if (typeof v.value !== "number") return err(new EvalError("INVALID_OPERAND", "Unary '-' requires number"));
      return ok(-v.value);
    }
    case "ternary": {
      const t = evalNode(node.test, scope, state);
      if (!t.ok) return t;
      return Boolean(t.value) ? evalNode(node.consequent, scope, state) : evalNode(node.alternate, scope, state);
    }
    case "call": {
      const fn = Object.hasOwn(state.functions, node.name)
        ? state.functions[node.name]
        : Object.hasOwn(BUILTIN_FUNCTIONS, node.name)
          ? BUILTIN_FUNCTIONS[node.name]
          : undefined;
      if (!fn) {
        return err(new EvalError("UNKNOWN_FUNCTION", `Function not allowlisted: ${node.name}`, 403));
      }
      const args: EvalValue[] = [];
      for (const argNode of node.args) {
        const res = evalNode(argNode, scope, state);
        if (!res.ok) return res;
        args.push(res.value);
      }
      return fn(...args);
    }
    case "binary": {
      if (node.op === "&&") {
        const l = evalNode(node.left, scope, state);
        if (!l.ok) return l;
        return Boolean(l.value) ? evalNode(node.right, scope, state) : ok(false);
      }
      if (node.op === "||") {
        const l = evalNode(node.left, scope, state);
        if (!l.ok) return l;
        return Boolean(l.value) ? ok(true) : evalNode(node.right, scope, state);
      }
      const lRes = evalNode(node.left, scope, state);
      if (!lRes.ok) return lRes;
      const rRes = evalNode(node.right, scope, state);
      if (!rRes.ok) return rRes;
      const l = lRes.value;
      const r = rRes.value;

      switch (node.op) {
        case "==": return ok(l === r);
        case "!=": return ok(l !== r);
        case "<": return ok(typeof l === "number" && typeof r === "number" && l < r);
        case "<=": return ok(typeof l === "number" && typeof r === "number" && l <= r);
        case ">": return ok(typeof l === "number" && typeof r === "number" && l > r);
        case ">=": return ok(typeof l === "number" && typeof r === "number" && l >= r);
        case "+": {
          if (typeof l === "number" && typeof r === "number") return ok(l + r);
          if (typeof l === "string" || typeof r === "string") return ok(String(l) + String(r));
          return err(new EvalError("INVALID_OPERAND", "Invalid '+' operands"));
        }
        case "-": return typeof l === "number" && typeof r === "number" ? ok(l - r) : err(new EvalError("INVALID_OPERAND", "Invalid '-' operands"));
        case "*": return typeof l === "number" && typeof r === "number" ? ok(l * r) : err(new EvalError("INVALID_OPERAND", "Invalid '*' operands"));
        case "/": {
          if (typeof l !== "number" || typeof r !== "number") return err(new EvalError("INVALID_OPERAND", "Invalid '/' operands"));
          if (r === 0) return err(new EvalError("DIVISION_BY_ZERO", "Division by zero"));
          return ok(l / r);
        }
        case "%": {
          if (typeof l !== "number" || typeof r !== "number") return err(new EvalError("INVALID_OPERAND", "Invalid '%' operands"));
          if (r === 0) return err(new EvalError("DIVISION_BY_ZERO", "Modulo by zero"));
          return ok(l % r);
        }
      }
    }
  }
}

export function evaluateAst(
  ast: EvalAstNode,
  scope: Readonly<Record<string, unknown>> = {},
  options?: EvalOptions
): Result<EvalValue, EvalError> {
  const bounds = resolveEvalBounds(options?.limits);
  const state: ExecState = {
    steps: 0,
    maxSteps: bounds.maxSteps,
    signal: options?.signal,
    functions: options?.functions ?? {}
  };
  return evalNode(ast, scope, state);
}

export function evaluateExpression(
  source: string,
  scope: Readonly<Record<string, unknown>> = {},
  options?: EvalOptions
): Result<EvalValue, EvalError> {
  const ast = parseExpression(source, options?.limits);
  if (!ast.ok) return ast;
  return evaluateAst(ast.value, scope, options);
}
