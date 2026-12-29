// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type IntegrityRule, type Result, type TransformationError } from "../types.js";

export function allOfRules<T>(id: string, rules: readonly IntegrityRule<T>[]): IntegrityRule<T> {
  return {
    id,
    check(value: Readonly<T>): Result<void> {
      for (const rule of rules) {
        const res = rule.check(value);
        if (!res.ok) return res;
      }
      return ok(undefined);
    }
  };
}

export function anyOfRules<T>(id: string, rules: readonly IntegrityRule<T>[]): IntegrityRule<T> {
  return {
    id,
    check(value: Readonly<T>): Result<void> {
      let lastError: TransformationError | undefined;
      for (const rule of rules) {
        const res = rule.check(value);
        if (res.ok) return ok(undefined);
        lastError = res.error;
      }
      return err(
        lastError ?? {
          code: "INTEGRITY_FAILED",
          stage: id,
          message: "No integrity rule passed",
          severity: "ERROR"
        }
      );
    }
  };
}
