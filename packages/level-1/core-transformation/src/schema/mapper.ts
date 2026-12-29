// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "../types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface FieldMappingRule {
  readonly from: string;
  readonly to: string;
  readonly defaultValue?: unknown;
  readonly required?: boolean;
  readonly convert?: (value: unknown) => Result<unknown>;
}

export function mapSchema<TOut extends Record<string, unknown>>(
  input: Readonly<Record<string, unknown>>,
  rules: readonly FieldMappingRule[]
): Result<TOut> {
  const out: Record<string, unknown> = {};

  for (const rule of rules) {
    if (FORBIDDEN_KEYS.has(rule.from) || FORBIDDEN_KEYS.has(rule.to)) {
      return err({
        code: "FORBIDDEN_KEY",
        stage: "schema-mapper",
        message: `Forbidden mapping key: ${rule.from} -> ${rule.to}`,
        path: [rule.to],
        severity: "FATAL"
      });
    }

    const hasOwn = Object.hasOwn(input, rule.from) && input[rule.from] !== undefined;
    let value: unknown = hasOwn ? input[rule.from] : rule.defaultValue;

    if (value === undefined) {
      if (rule.required) {
        return err({
          code: "REQUIRED_FIELD_MISSING",
          stage: "schema-mapper",
          message: `Missing required source field: ${rule.from}`,
          path: [rule.from],
          severity: "ERROR"
        });
      }
      continue;
    }

    if (rule.convert) {
      const converted = rule.convert(value);
      if (!converted.ok) return converted;
      value = converted.value;
    }

    out[rule.to] = value;
  }

  return ok(out as TOut);
}
