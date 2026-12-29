// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "../types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function normalizeValue(value: unknown, seen = new WeakSet<object>()): Result<unknown> {
  if (value === null || typeof value !== "object") {
    return ok(value);
  }
  const obj = value as object;
  if (seen.has(obj)) {
    return err({
      code: "CIRCULAR_REFERENCE",
      stage: "normalizer",
      message: "Circular reference detected during normalization",
      severity: "FATAL"
    });
  }
  seen.add(obj);

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const norm = normalizeValue(item, seen);
      if (!norm.ok) {
        seen.delete(obj);
        return norm;
      }
      out.push(norm.value);
    }
    seen.delete(obj);
    return ok(out);
  }

  const keys = Object.keys(value as Record<string, unknown>).sort();
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      seen.delete(obj);
      return err({
        code: "FORBIDDEN_KEY",
        stage: "normalizer",
        message: `Forbidden key detected: ${key}`,
        path: [key],
        severity: "FATAL"
      });
    }
    const raw = (value as Record<string, unknown>)[key];
    if (raw === undefined) continue;
    const norm = normalizeValue(raw, seen);
    if (!norm.ok) {
      seen.delete(obj);
      return norm;
    }
    out[key] = norm.value;
  }
  seen.delete(obj);
  return ok(out);
}
