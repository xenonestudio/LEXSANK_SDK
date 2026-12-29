// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { EvalError } from "./errors.js";

export interface EvalPerformanceBounds {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxSteps: number;
  readonly maxScriptBytes: number;
  readonly timeoutMs: number;
}

export const DEFAULT_EVAL_BOUNDS: EvalPerformanceBounds = {
  maxDepth: 32,
  maxNodes: 1_024,
  maxSteps: 10_000,
  maxScriptBytes: 65_536,
  timeoutMs: 50
};

export type EvalPrimitive = number | string | boolean | null;
export type EvalValue = EvalPrimitive | Readonly<Record<string, unknown>> | readonly unknown[];
export type EvalFn = (...args: readonly EvalValue[]) => Result<EvalValue, EvalError>;

export interface EvalOptions {
  readonly clock?: ClockProvider;
  readonly limits?: Partial<EvalPerformanceBounds>;
  readonly signal?: AbortSignal;
  readonly functions?: Readonly<Record<string, EvalFn>>;
}

export type EvalAstNode =
  | { readonly kind: "literal"; readonly value: EvalPrimitive }
  | { readonly kind: "ident"; readonly path: readonly string[] }
  | { readonly kind: "unary"; readonly op: "-" | "!"; readonly operand: EvalAstNode }
  | {
      readonly kind: "binary";
      readonly op: "+" | "-" | "*" | "/" | "%" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "&&" | "||";
      readonly left: EvalAstNode;
      readonly right: EvalAstNode;
    }
  | {
      readonly kind: "ternary";
      readonly test: EvalAstNode;
      readonly consequent: EvalAstNode;
      readonly alternate: EvalAstNode;
    }
  | { readonly kind: "call"; readonly name: string; readonly args: readonly EvalAstNode[] };

export function resolveEvalBounds(partial?: Partial<EvalPerformanceBounds>): EvalPerformanceBounds {
  return {
    maxDepth: partial?.maxDepth ?? DEFAULT_EVAL_BOUNDS.maxDepth,
    maxNodes: partial?.maxNodes ?? DEFAULT_EVAL_BOUNDS.maxNodes,
    maxSteps: partial?.maxSteps ?? DEFAULT_EVAL_BOUNDS.maxSteps,
    maxScriptBytes: partial?.maxScriptBytes ?? DEFAULT_EVAL_BOUNDS.maxScriptBytes,
    timeoutMs: partial?.timeoutMs ?? DEFAULT_EVAL_BOUNDS.timeoutMs
  };
}
