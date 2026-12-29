// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { EvalError } from "./errors.js";
import { resolveEvalBounds, type EvalAstNode, type EvalPerformanceBounds } from "./types.js";

const textEncoder = new TextEncoder();
const FORBIDDEN_IDS = new Set(["__proto__", "constructor", "prototype", "globalThis", "process", "eval", "Function"]);

type Token =
  | { readonly type: "number"; readonly value: number }
  | { readonly type: "string"; readonly value: string }
  | { readonly type: "ident"; readonly value: string }
  | { readonly type: "op"; readonly value: string }
  | { readonly type: "paren"; readonly value: "(" | ")" }
  | { readonly type: "comma" }
  | { readonly type: "dot" }
  | { readonly type: "question" }
  | { readonly type: "colon" }
  | { readonly type: "eof" };

function tokenize(source: string): Result<readonly Token[], EvalError> {
  const tokens: Token[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i]!;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }

    const two = source.slice(i, i + 2);
    if (two === "==" || two === "!=" || two === "<=" || two === ">=" || two === "&&" || two === "||") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "<" || ch === ">" || ch === "!") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    if (ch === ",") { tokens.push({ type: "comma" }); i++; continue; }
    if (ch === ".") { tokens.push({ type: "dot" }); i++; continue; }
    if (ch === "?") { tokens.push({ type: "question" }); i++; continue; }
    if (ch === ":") { tokens.push({ type: "colon" }); i++; continue; }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = "";
      let closed = false;
      while (i < len) {
        const c = source[i]!;
        if (c === quote) { closed = true; i++; break; }
        str += c;
        i++;
      }
      if (!closed) return err(new EvalError("PARSE_ERROR", "Unterminated string literal"));
      tokens.push({ type: "string", value: str });
      continue;
    }

    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let numStr = "";
      while (i < len && ((source[i]! >= "0" && source[i]! <= "9") || source[i] === ".")) {
        numStr += source[i]!;
        i++;
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) return err(new EvalError("PARSE_ERROR", `Invalid number: ${numStr}`));
      tokens.push({ type: "number", value });
      continue;
    }

    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      let id = "";
      while (i < len) {
        const c = source[i]!;
        const isAlnum = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_";
        if (!isAlnum) break;
        id += c;
        i++;
        if (id.length > 128) {
          return err(new EvalError("BUDGET_EXCEEDED", "Identifier length exceeds maximum (128 chars)"));
        }
      }
      tokens.push({ type: "ident", value: id });
      continue;
    }

    return err(new EvalError("PARSE_ERROR", `Unexpected character: ${ch}`));
  }

  tokens.push({ type: "eof" });
  return ok(tokens);
}

class Parser {
  private pos = 0;
  private nodes = 0;
  public constructor(
    private readonly tokens: readonly Token[],
    private readonly bounds: EvalPerformanceBounds
  ) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: "eof" };
  }

  private next(): Token {
    const t = this.peek();
    this.pos += 1;
    return t;
  }

  private tickNode(depth: number): Result<void, EvalError> {
    if (depth > this.bounds.maxDepth) {
      return err(new EvalError("BUDGET_EXCEEDED", `AST exceeded maxDepth (${this.bounds.maxDepth})`));
    }
    this.nodes += 1;
    if (this.nodes > this.bounds.maxNodes) {
      return err(new EvalError("BUDGET_EXCEEDED", `AST exceeded maxNodes (${this.bounds.maxNodes})`));
    }
    return ok(undefined);
  }

  public parse(): Result<EvalAstNode, EvalError> {
    const expr = this.parseTernary(0);
    if (!expr.ok) return expr;
    if (this.peek().type !== "eof") {
      return err(new EvalError("PARSE_ERROR", "Unexpected trailing tokens"));
    }
    return expr;
  }

  private parseTernary(depth: number): Result<EvalAstNode, EvalError> {
    const test = this.parseOr(depth + 1);
    if (!test.ok) return test;
    if (this.peek().type === "question") {
      this.next();
      const cons = this.parseTernary(depth + 1);
      if (!cons.ok) return cons;
      if (this.peek().type !== "colon") {
        return err(new EvalError("PARSE_ERROR", "Expected ':' in ternary expression"));
      }
      this.next();
      const alt = this.parseTernary(depth + 1);
      if (!alt.ok) return alt;
      const tick = this.tickNode(depth);
      if (!tick.ok) return tick;
      return ok({ kind: "ternary", test: test.value, consequent: cons.value, alternate: alt.value });
    }
    return test;
  }

  private parseBinary(
    ops: readonly string[],
    sub: (d: number) => Result<EvalAstNode, EvalError>,
    depth: number
  ): Result<EvalAstNode, EvalError> {
    let leftRes = sub(depth + 1);
    if (!leftRes.ok) return leftRes;
    let leftNode = leftRes.value;
    while (this.peek().type === "op" && ops.includes((this.peek() as { type: "op"; value: string }).value)) {
      const opTok = this.next() as { type: "op"; value: string };
      const rightRes = sub(depth + 1);
      if (!rightRes.ok) return rightRes;
      const tick = this.tickNode(depth);
      if (!tick.ok) return tick;
      leftNode = {
        kind: "binary",
        op: opTok.value as Extract<EvalAstNode, { kind: "binary" }>["op"],
        left: leftNode,
        right: rightRes.value
      };
    }
    return ok(leftNode);
  }

  private parseOr(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["||"], (d) => this.parseAnd(d), depth);
  }
  private parseAnd(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["&&"], (d) => this.parseEq(d), depth);
  }
  private parseEq(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["==", "!="], (d) => this.parseCmp(d), depth);
  }
  private parseCmp(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["<", "<=", ">", ">="], (d) => this.parseAdd(d), depth);
  }
  private parseAdd(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["+", "-"], (d) => this.parseMul(d), depth);
  }
  private parseMul(depth: number): Result<EvalAstNode, EvalError> {
    return this.parseBinary(["*", "/", "%"], (d) => this.parseUnary(d), depth);
  }

  private parseUnary(depth: number): Result<EvalAstNode, EvalError> {
    const t = this.peek();
    if (t.type === "op" && (t.value === "-" || t.value === "!")) {
      this.next();
      const operand = this.parseUnary(depth + 1);
      if (!operand.ok) return operand;
      const tick = this.tickNode(depth);
      if (!tick.ok) return tick;
      return ok({ kind: "unary", op: t.value, operand: operand.value });
    }
    return this.parsePrimary(depth + 1);
  }

  private parsePrimary(depth: number): Result<EvalAstNode, EvalError> {
    const tick = this.tickNode(depth);
    if (!tick.ok) return tick;

    const t = this.next();
    if (t.type === "number") return ok({ kind: "literal", value: t.value });
    if (t.type === "string") return ok({ kind: "literal", value: t.value });

    if (t.type === "paren" && t.value === "(") {
      const inner = this.parseTernary(depth + 1);
      if (!inner.ok) return inner;
      const close = this.next();
      if (close.type !== "paren" || close.value !== ")") {
        return err(new EvalError("PARSE_ERROR", "Expected closing ')'"));
      }
      return inner;
    }

    if (t.type === "ident") {
      if (t.value === "true") return ok({ kind: "literal", value: true });
      if (t.value === "false") return ok({ kind: "literal", value: false });
      if (t.value === "null") return ok({ kind: "literal", value: null });
      if (FORBIDDEN_IDS.has(t.value)) {
        return err(new EvalError("FORBIDDEN_IDENTIFIER", `Forbidden identifier: ${t.value}`, 403));
      }

      if (this.peek().type === "paren" && (this.peek() as { type: "paren"; value: string }).value === "(") {
        this.next();
        const args: EvalAstNode[] = [];
        if (!(this.peek().type === "paren" && (this.peek() as { type: "paren"; value: string }).value === ")")) {
          while (true) {
            const arg = this.parseTernary(depth + 1);
            if (!arg.ok) return arg;
            args.push(arg.value);
            if (this.peek().type === "comma") {
              this.next();
              continue;
            }
            break;
          }
        }
        const close = this.next();
        if (close.type !== "paren" || close.value !== ")") {
          return err(new EvalError("PARSE_ERROR", "Expected ')' after function arguments"));
        }
        return ok({ kind: "call", name: t.value, args });
      }

      const path: string[] = [t.value];
      while (this.peek().type === "dot") {
        this.next();
        const seg = this.next();
        if (seg.type !== "ident") {
          return err(new EvalError("PARSE_ERROR", "Expected identifier after '.'"));
        }
        if (FORBIDDEN_IDS.has(seg.value)) {
          return err(new EvalError("FORBIDDEN_IDENTIFIER", `Forbidden property: ${seg.value}`, 403));
        }
        path.push(seg.value);
      }
      return ok({ kind: "ident", path });
    }

    return err(new EvalError("PARSE_ERROR", "Unexpected token in expression"));
  }
}

export function parseExpression(
  source: string,
  limits?: Partial<EvalPerformanceBounds>
): Result<EvalAstNode, EvalError> {
  const bounds = resolveEvalBounds(limits);
  const byteLen = textEncoder.encode(source).byteLength;
  if (byteLen > bounds.maxScriptBytes) {
    return err(
      new EvalError(
        "PAYLOAD_TOO_LARGE",
        `Expression (${byteLen}B) exceeds maxScriptBytes (${bounds.maxScriptBytes}B)`,
        413
      )
    );
  }
  const tokRes = tokenize(source);
  if (!tokRes.ok) return tokRes;
  return new Parser(tokRes.value, bounds).parse();
}
