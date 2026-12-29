// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import {
  DEFAULT_SAFETY_BUDGET,
  SafetyError,
  type SafetyBudget,
  type SafetyDecision,
  type SafetyReport,
  type SafetySeverity,
  type SafetyViolation
} from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function assertSafetyBudget(
  input: unknown,
  budget: SafetyBudget = DEFAULT_SAFETY_BUDGET
): Result<void, SafetyError> {
  const seen = new WeakSet<object>();
  let items = 0;
  let estBytes = 0;

  const visit = (val: unknown, depth: number): Result<void, SafetyError> => {
    if (depth > budget.maxDepth) {
      return err(new SafetyError("SAFETY_BUDGET_EXCEEDED", `Max depth (${budget.maxDepth}) exceeded`, 413));
    }
    if (val === null || val === undefined) {
      estBytes += 4;
      return ok(undefined);
    }
    if (typeof val === "string") {
      if (val.length > budget.maxStringLength) {
        return err(
          new SafetyError("SAFETY_BUDGET_EXCEEDED", `String length exceeds ${budget.maxStringLength}`, 413)
        );
      }
      estBytes += val.length * 2;
      if (estBytes > budget.maxEstimatedBytes) {
        return err(
          new SafetyError("SAFETY_BUDGET_EXCEEDED", `Estimated payload bytes exceed ${budget.maxEstimatedBytes}`, 413)
        );
      }
      return ok(undefined);
    }
    if (typeof val === "number" || typeof val === "boolean" || typeof val === "bigint") {
      estBytes += 8;
      return ok(undefined);
    }
    if (typeof val !== "object") {
      return ok(undefined);
    }
    if (seen.has(val)) {
      return err(new SafetyError("SAFETY_CIRCULAR_INPUT", "Circular reference detected in input", 400));
    }
    seen.add(val);
    try {
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) {
          items++;
          if (items > budget.maxItems) {
            return err(new SafetyError("SAFETY_BUDGET_EXCEEDED", `Max items (${budget.maxItems}) exceeded`, 413));
          }
          const r = visit(val[i], depth + 1);
          if (!r.ok) return r;
        }
        return ok(undefined);
      }
      const keys = Object.keys(val as Record<string, unknown>);
      for (const k of keys) {
        if (FORBIDDEN_KEYS.has(k)) {
          return err(new SafetyError("SAFETY_UNSAFE_KEY", `Forbidden key detected: ${k}`, 400));
        }
        items++;
        if (items > budget.maxItems) {
          return err(new SafetyError("SAFETY_BUDGET_EXCEEDED", `Max items (${budget.maxItems}) exceeded`, 413));
        }
        estBytes += k.length * 2;
        if (estBytes > budget.maxEstimatedBytes) {
          return err(
            new SafetyError("SAFETY_BUDGET_EXCEEDED", `Estimated payload bytes exceed ${budget.maxEstimatedBytes}`, 413)
          );
        }
        const r = visit((val as Record<string, unknown>)[k], depth + 1);
        if (!r.ok) return r;
      }
      return ok(undefined);
    } finally {
      seen.delete(val);
    }
  };

  return visit(input, 0);
}

export interface SafetyRule {
  readonly id: string;
  readonly severity: SafetySeverity;
  check(input: unknown, ctx: ExecutionContext): { readonly violated: boolean; readonly message?: string; readonly context?: Record<string, unknown> };
}

function decisionForSeverity(sev: SafetySeverity): SafetyDecision {
  if (sev === "critical") return "halt";
  if (sev === "high") return "block";
  if (sev === "medium") return "warn";
  return "allow";
}

const DECISION_RANK: Readonly<Record<SafetyDecision, number>> = {
  allow: 0,
  warn: 1,
  block: 2,
  halt: 3
};

export class SafetyGuardrailEngine {
  private readonly rules: SafetyRule[] = [];
  private readonly clock: ClockProvider;

  public constructor(clock: ClockProvider = new SystemClock()) {
    this.clock = clock;
  }

  public registerRule(rule: SafetyRule): Result<void, SafetyError> {
    if (!rule.id.trim()) {
      return err(new SafetyError("SAFETY_INVALID_ARGUMENT", "Safety rule id must not be empty", 400));
    }
    if (this.rules.some((r) => r.id === rule.id)) {
      return err(new SafetyError("SAFETY_INVALID_ARGUMENT", `Duplicate safety rule id: ${rule.id}`, 409));
    }
    this.rules.push(rule);
    return ok(undefined);
  }

  public evaluate(input: unknown, ctx: ExecutionContext): Result<SafetyReport, SafetyError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(
        new SafetyError(
          ctx.signal?.aborted ? "SAFETY_ABORTED" : "SAFETY_INVALID_ARGUMENT",
          active.error.message,
          active.error.statusCode
        )
      );
    }

    const nowIso = this.clock.nowIso();
    const violations: SafetyViolation[] = [];
    let decision: SafetyDecision = "allow";

    for (const rule of this.rules) {
      if (ctx.signal?.aborted) {
        return err(new SafetyError("SAFETY_ABORTED", "Safety evaluation aborted", 499));
      }
      try {
        const res = rule.check(input, ctx);
        if (res.violated) {
          violations.push({
            ruleId: rule.id,
            severity: rule.severity,
            message: res.message ?? `Guardrail violated: ${rule.id}`,
            detectedAtIso: nowIso,
            ...(res.context ? { context: redactObject(res.context) } : {})
          });
          const next = decisionForSeverity(rule.severity);
          if (DECISION_RANK[next] > DECISION_RANK[decision]) {
            decision = next;
          }
        }
      } catch (cause) {
        const msg = cause instanceof Error ? cause.message : "Guardrail rule threw unexpectedly";
        return err(new SafetyError("SAFETY_RULE_ERROR", msg, 500, { ruleId: rule.id }));
      }
    }

    return ok({
      decision,
      allowed: decision === "allow" || decision === "warn",
      violations,
      evaluatedAtIso: nowIso
    });
  }
}
