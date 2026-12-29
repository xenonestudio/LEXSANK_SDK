// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { AccessRequest, PolicyCondition } from "./contracts.js";

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

function resolveField(request: AccessRequest, fieldPath: string): unknown {
  const segments = fieldPath.split(".");
  let current: unknown = request;
  for (const seg of segments) {
    if (!seg || FORBIDDEN.has(seg)) return undefined;
    if (current === null || typeof current !== "object") return undefined;
    if (!Object.hasOwn(current as object, seg)) return undefined;
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}

export function evaluateCondition(condition: PolicyCondition, request: AccessRequest): boolean {
  const actual = resolveField(request, condition.field);
  if (actual === undefined) return false;
  const expected = condition.value;

  switch (condition.operator) {
    case "EQ":
      return actual === expected;
    case "NEQ":
      return actual !== expected;
    case "IN":
      return Array.isArray(expected) && expected.includes(actual as string | number | boolean);
    case "NOT_IN":
      return Array.isArray(expected) && !expected.includes(actual as string | number | boolean);
    case "GTE":
      return typeof actual === "number" && typeof expected === "number" && actual >= expected;
    case "LTE":
      return typeof actual === "number" && typeof expected === "number" && actual <= expected;
    case "STARTS_WITH":
      return typeof actual === "string" && typeof expected === "string" && actual.startsWith(expected);
  }
}

export function evaluateAllConditions(
  conditions: readonly PolicyCondition[] | undefined,
  request: AccessRequest
): boolean {
  if (!conditions || conditions.length === 0) return true;
  for (const cond of conditions) {
    if (!evaluateCondition(cond, request)) return false;
  }
  return true;
}
